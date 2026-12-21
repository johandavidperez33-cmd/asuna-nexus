import { USyncQuery, USyncUser } from 'baileys';
import { CacheLRU } from '../core/cache.ts';
import { setTimeout as esperar } from 'node:timers/promises';

type Clave = {
    participant?: string | null;
    participantAlt?: string | null;
    remoteJid?: string | null;
    remoteJidAlt?: string | null;
};

// El identificador LID también es numérico. Solo un JID telefónico sirve para vincular.
export function telefonoSubbot(key: Clave): string {
    const grupo = key.remoteJid?.endsWith('@g.us');
    const origen = grupo ? key.participant : key.remoteJid;
    const alterno = grupo ? key.participantAlt : key.remoteJidAlt;
    const jid = origen?.endsWith('@lid') ? alterno : origen;
    return /^([1-9]\d{7,14})(?::\d+)?@s\.whatsapp\.net$/.exec(jid ?? '')?.[1] ?? '';
}

export type FuenteTelefono = {
    executeUSyncQuery?(q: USyncQuery): Promise<{ list?: Record<string, unknown>[] } | undefined>;
    signalRepository?: { lidMapping?: { getPNForLID?(lid: string): Promise<string | null | undefined> } };
    groupMetadata?(jid: string): Promise<{ participants: { id: string; lid?: string; phoneNumber?: string }[] }>;
};

function lidBase(jid?: string | null): string {
    return jid?.match(/^(\d+)(?::\d+)?@lid$/)?.[1] ?? '';
}

// Asociaciones explícitas recibidas de WhatsApp en esta conexión. Un LID
// sin su teléfono asociado no basta para pedir un código.
type Identidad = { id?: string; lid?: string; phoneNumber?: string };
const recientes = new WeakMap<object, CacheLRU<string, string>>();
function pareja(m: Identidad) {
    const lid = lidBase(m.id) || lidBase(m.lid);
    const numero = telefonoSubbot({ remoteJid: m.phoneNumber }) || telefonoSubbot({ remoteJid: m.id });
    return { lid, numero };
}

export function recordarTelefonos(sock: object, miembros: Identidad[]) {
    let cache = recientes.get(sock);
    if (!cache) {
        cache = new CacheLRU({ max: 5000, ttlMs: 300_000 });
        recientes.set(sock, cache);
    }
    for (const m of miembros) {
        const { lid, numero } = pareja(m);
        if (lid && numero) cache.set(lid, numero);
    }
}

async function buscarMapa(sock: FuenteTelefono, lid: string) {
    try {
        const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(lid + '@lid');
        const numero = telefonoSubbot({ remoteJid: pn });
        if (numero) return numero;
    } catch { /* El almacén local puede no estar disponible. */ }
    return recientes.get(sock)?.get(lid) ?? '';
}

/** Por qué no apareció un número, sin datos de la persona (para el registro). */
export async function diagnosticoTelefono(key: Clave, sock: FuenteTelefono & { user?: { id?: string; lid?: string } }): Promise<Record<string, unknown>> {
    if (!key.remoteJid?.endsWith('@g.us')) return { grupo: false };
    const m = await sock.groupMetadata?.(key.remoteJid).catch(() => null);
    if (!m) return { grupo: true, miembros: 'sin respuesta' };
    const es = (p: Identidad, lid: string, pn = '') => (!!lid && (lidBase(p.id) === lid || lidBase(p.lid) === lid)) || (!!pn && pareja(p).numero === pn);
    const bot = m.participants.find((p) => es(p, lidBase(sock.user?.lid), telefonoSubbot({ remoteJid: sock.user?.id })));
    const persona = m.participants.find((p) => es(p, lidBase(key.participant)));
    return { grupo: true, botAdmin: !!(bot as { admin?: string | null } | undefined)?.admin, enLista: !!persona, conUsuario: !!(persona as { username?: string } | undefined)?.username,
        miembros: m.participants.length, conNumero: m.participants.filter((p) => pareja(p).numero).length };
}

/** Le pregunta a WhatsApp por ese LID. Contesta el teléfono solo si la cuenta lo deja ver; si no, ''. */
async function consultarLid(sock: FuenteTelefono, lid: string): Promise<string> {
    if (!sock.executeUSyncQuery) return '';
    const jid = lid + '@lid';
    try {
        const q = new USyncQuery().withContactProtocol().withLIDProtocol().withUser(new USyncUser().withId(jid).withLid(jid));
        const r = await Promise.race([sock.executeUSyncQuery(q), esperar(6_000, undefined, { ref: false })]);
        const filas = r?.list ?? [];
        // Se pidió una sola persona: con otra cantidad, u otro LID, no se puede saber de quién es el número.
        if (filas.length !== 1 || (filas[0]!.lid && lidBase(String(filas[0]!.lid)) !== lid)) return '';
        return telefonoSubbot({ remoteJid: String(filas[0]!.pn ?? '') }) || telefonoSubbot({ remoteJid: String(filas[0]!.id ?? '') });
    } catch { return ''; }
}

export async function resolverTelefonoSubbot(key: Clave, sock: FuenteTelefono): Promise<string> {
    const directo = telefonoSubbot(key);
    if (directo) return directo;
    const grupo = key.remoteJid?.endsWith('@g.us') ? key.remoteJid : '';
    const lid = lidBase(grupo ? key.participant : key.remoteJid);
    if (!lid) return '';
    const local = await buscarMapa(sock, lid);
    if (local) return local;
    if (!grupo) return consultarLid(sock, lid);
    // El alta en el grupo y el mapeo pueden llegar después de .code.
    for (const demora of [0, 1500]) {
        if (demora) {
            if (!recientes.has(sock)) break;
            await esperar(demora);
            const actualizado = await buscarMapa(sock, lid);
            if (actualizado) return actualizado;
        }
        if (!sock.groupMetadata) continue;
        try {
            const { participants } = await sock.groupMetadata(grupo);
            const miembro = participants.find(p => lidBase(p.id) === lid || lidBase(p.lid) === lid);
            if (miembro) {
                const identidad = pareja(miembro);
                if (identidad.lid === lid && identidad.numero) return identidad.numero;
            }
        } catch { /* Sin datos verificables, no generar un código. */ }
    }
    return await buscarMapa(sock, lid) || consultarLid(sock, lid);
}
