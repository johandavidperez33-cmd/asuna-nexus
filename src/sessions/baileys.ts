// Fábrica de sockets reales de Baileys, configurada para gastar poca RAM:
// - sin historial completo (syncFullHistory: false). El historial inicial mínimo SÍ se deja pasar:
//   Baileys lo necesita para los mapeos LID (sin él, avisa que fallan descifrados). No se guarda en RAM.
// - credenciales en SQLite (un archivo por sesión), escrituras atómicas
// - cachés compartidas y acotadas: metadatos de grupos (iguales para todas las sesiones) y
//   mensajes enviados recientes (Baileys los necesita para reenviar si el otro no pudo descifrar)
// No se desactiva nada del cifrado ni de la consistencia de sesiones.

import path from 'node:path';
import { recordarTelefonos } from '../messages/telefono-subbot.ts';
import { makeWASocket, useSqliteAuthState, fetchLatestBaileysVersion, Browsers, type UserFacingSocketConfig, type WAMessageKey, type GroupMetadata, type proto } from 'baileys';
import { CacheLRU } from '../core/cache.ts';
import type { Logger } from '../core/logger.ts';
import type { FabricaSocket, SocketMinimo } from './connection.ts';
import { usarAuthCifrado } from './boveda.ts';

export interface CachesCompartidas {
    grupos: CacheLRU<string, GroupMetadata>;
    enviados: CacheLRU<string, proto.IMessage>;
}

export function crearCaches(): CachesCompartidas {
    return {
        grupos: new CacheLRU<string, GroupMetadata>({ max: 5_000, ttlMs: 10 * 60_000 }),
        enviados: new CacheLRU<string, proto.IMessage>({ max: 20_000, ttlMs: 10 * 60_000 }),
    };
}

type Version = [number, number, number];
let versionWa: { version: Version | undefined; hasta: number } | undefined;
let consultaWa: Promise<Version | undefined> | undefined;

/** Una sola consulta a la vez para todas las sesiones; si falla, no se repite en 5 minutos y se usa la última buena. */
function versionWhatsApp(log: Logger): Promise<Version | undefined> {
    if (versionWa && versionWa.hasta > Date.now()) return Promise.resolve(versionWa.version);
    return consultaWa ??= (async () => {
        let reloj: NodeJS.Timeout | undefined;
        try {
            const r = await Promise.race([
                fetchLatestBaileysVersion(),
                new Promise<never>((_, no) => { reloj = setTimeout(() => no(new Error('sin respuesta en 10 s')), 10_000); }),
            ]);
            if (!r.isLatest) throw r.error instanceof Error ? r.error : new Error('respuesta inválida');
            versionWa = { version: r.version as Version, hasta: Date.now() + 6 * 3_600_000 };
        } catch (e) {
            log.warn({ err: (e as Error).message }, 'no pude consultar la versión de WhatsApp Web; uso la última conocida');
            versionWa = { version: versionWa?.version, hasta: Date.now() + 5 * 60_000 };
        } finally {
            clearTimeout(reloj);
            consultaWa = undefined;
        }
        return versionWa.version;
    })();
}

type Tabla = { max: number; ttl: number; size: number; constructor: new (o: Record<string, unknown>) => Tabla };
/**
 * Baileys reserva por adelantado tablas de 10.000 huecos en CADA socket (~0,8 MB) para contar reintentos de descifrado.
 * Un sub-bot no llega ni cerca: se cambian, recién creadas y vacías, por otras iguales pero más chicas.
 */
export function adelgazarReintentos(sock: { messageRetryManager?: unknown }): number {
    const g = sock.messageRetryManager as Record<string, Tabla | undefined> | null | undefined;
    let cambiadas = 0;
    for (const [campo, max] of [['sessionRecreateHistory', 1_000], ['retryCounters', 1_000], ['baseKeys', 256], ['groupStatusIds', 256]] as const) {
        const t = g?.[campo];
        // Si otra versión de Baileys cambia esto por dentro, se deja como venga.
        if (!g || !t || t.size !== 0 || !(t.max > max) || !(t.ttl > 0)) continue;
        g[campo] = new t.constructor({ max, ttl: t.ttl, ttlAutopurge: true, ...(campo === 'retryCounters' ? { updateAgeOnGet: true } : {}) });
        cambiadas++;
    }
    return cambiadas;
}

export function fabricaBaileys(dirSesiones: string, caches: CachesCompartidas, log: Logger, llaveMaestra: Buffer | null = null, laboratorio: Partial<UserFacingSocketConfig> = {}): FabricaSocket {
    if (!llaveMaestra) log.warn('NEXUS_CLAVE_BOVEDA no está puesta: las credenciales de las sesiones quedan SIN cifrar en el disco');
    const logBaileys = log.child({ modulo: 'baileys' }, { level: 'warn' });
    return async (sesionId: string): Promise<SocketMinimo> => {
        const version = await versionWhatsApp(log);
        const ruta = path.join(dirSesiones, sesionId + '.db');
        const { state, saveCreds, close } = llaveMaestra
            ? await usarAuthCifrado(ruta, sesionId, llaveMaestra)
            : await useSqliteAuthState({ dbPath: ruta, driver: 'node:sqlite' });
        const sock = makeWASocket({
            auth: state,
            ...(version ? { version } : {}),
            logger: logBaileys.child({ sesion: sesionId }) as never,
            browser: Browsers.ubuntu('Chrome'),
            markOnlineOnConnect: false,
            syncFullHistory: false,
            generateHighQualityLinkPreview: false,
            emitOwnEvents: false,
            cachedGroupMetadata: async (jid: string) => caches.grupos.get(jid),
            getMessage: async (key: WAMessageKey) => (key.id ? caches.enviados.get(key.id) : undefined),
            ...laboratorio,
        });
        adelgazarReintentos(sock);
        if (sesionId === 'principal') {
            recordarTelefonos(sock, []);
            sock.ev.on('contacts.upsert', contactos => recordarTelefonos(sock, contactos));
            sock.ev.on('contacts.update', contactos => recordarTelefonos(sock, contactos));
            sock.ev.on('lid-mapping.update', m => recordarTelefonos(sock, [{ lid: m.lid, phoneNumber: m.pn }]));
            sock.ev.on('group-participants.update', m => {
                if (m.action === 'add') recordarTelefonos(sock, m.participants);
            });
            sock.ev.on('group.join-request', m => {
                recordarTelefonos(sock, [{ id: m.participant, phoneNumber: m.participantPn }]);
            });
        }
        sock.ev.on('creds.update', () => {
            void Promise.resolve(saveCreds()).catch((e: Error) => log.error({ sesion: sesionId, err: e.message }, 'no pude guardar credenciales'));
        });
        sock.ev.on('groups.update', (cambios) => { for (const c of cambios) if (c.id) caches.grupos.delete(c.id); });
        sock.ev.on('group-participants.update', (c) => { caches.grupos.delete(c.id); });
        // Al cerrar el socket se cierra también el archivo de credenciales (no deja handles abiertos).
        let cerrado = false;
        const cerrarCreds = () => { if (!cerrado) { cerrado = true; try { close(); } catch { /* ya cerrado */ } } };
        sock.ev.on('connection.update', (u) => { if (u.connection === 'close') cerrarCreds(); });
        const terminar = sock.end.bind(sock);
        sock.end = async (error?: Error) => {
            // Lo último que cambió en las credenciales se guarda antes de soltar el archivo.
            if (!cerrado) await Promise.resolve(saveCreds()).catch((e: Error) => log.error({ sesion: sesionId, err: e.message }, 'no pude guardar credenciales al cerrar'));
            try { await terminar(error); } finally { cerrarCreds(); }
        };
        return sock as unknown as SocketMinimo;
    };
}
