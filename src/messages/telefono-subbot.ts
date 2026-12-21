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

export async function resolverTelefonoSubbot(key: Clave, sock: FuenteTelefono): Promise<string> {
    const directo = telefonoSubbot(key);
    if (directo) return directo;
    const grupo = key.remoteJid?.endsWith('@g.us') ? key.remoteJid : '';
    const lid = lidBase(grupo ? key.participant : key.remoteJid);
    if (!lid) return '';
    const local = await buscarMapa(sock, lid);
    if (local || !grupo) return local;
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
    return buscarMapa(sock, lid);
}
