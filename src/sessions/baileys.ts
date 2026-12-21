// Fábrica de sockets reales de Baileys, configurada para gastar poca RAM:
// - sin historial completo (syncFullHistory: false). El historial inicial mínimo SÍ se deja pasar:
//   Baileys lo necesita para los mapeos LID (sin él, avisa que fallan descifrados). No se guarda en RAM.
// - credenciales en SQLite (un archivo por sesión), escrituras atómicas
// - cachés compartidas y acotadas: metadatos de grupos (iguales para todas las sesiones) y
//   mensajes enviados recientes (Baileys los necesita para reenviar si el otro no pudo descifrar)
// No se desactiva nada del cifrado ni de la consistencia de sesiones.

import path from 'node:path';
import { recordarTelefonos } from '../messages/telefono-subbot.ts';
import { makeWASocket, useSqliteAuthState, fetchLatestBaileysVersion, Browsers, type WAMessageKey, type GroupMetadata, type proto } from 'baileys';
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

let versionWa: { version: [number, number, number]; hasta: number } | undefined;

async function versionWhatsApp(log: Logger): Promise<[number, number, number] | undefined> {
    if (versionWa && versionWa.hasta > Date.now()) return versionWa.version;
    try {
        const r = await fetchLatestBaileysVersion();
        versionWa = { version: r.version as [number, number, number], hasta: Date.now() + 6 * 3_600_000 };
        return versionWa.version;
    } catch (e) {
        log.warn({ err: (e as Error).message }, 'no pude consultar la versión de WhatsApp Web; uso la que trae Baileys');
        return undefined;
    }
}

export function fabricaBaileys(dirSesiones: string, caches: CachesCompartidas, log: Logger, llaveMaestra: Buffer | null = null): FabricaSocket {
    if (!llaveMaestra) log.warn('NEXUS_CLAVE_BOVEDA no está puesta: las credenciales de las sesiones quedan SIN cifrar en el disco');
    const logBaileys = log.child({ modulo: 'baileys' }, { level: 'warn' });
    return async (sesionId: string): Promise<SocketMinimo> => {
        const ruta = path.join(dirSesiones, sesionId + '.db');
        const { state, saveCreds, close } = llaveMaestra
            ? await usarAuthCifrado(ruta, sesionId, llaveMaestra)
            : await useSqliteAuthState({ dbPath: ruta, driver: 'node:sqlite' });
        const version = await versionWhatsApp(log);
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
        });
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
        sock.ev.on('creds.update', () => { void saveCreds(); });
        sock.ev.on('groups.update', (cambios) => { for (const c of cambios) if (c.id) caches.grupos.delete(c.id); });
        sock.ev.on('group-participants.update', (c) => { caches.grupos.delete(c.id); });
        // Al cerrar el socket se cierra también el archivo de credenciales (no deja handles abiertos).
        let cerrado = false;
        const cerrarCreds = () => { if (!cerrado) { cerrado = true; try { close(); } catch { /* ya cerrado */ } } };
        sock.ev.on('connection.update', (u) => { if (u.connection === 'close') cerrarCreds(); });
        const terminar = sock.end.bind(sock);
        sock.end = async (error?: Error) => { try { await terminar(error); } finally { cerrarCreds(); } };
        return sock as unknown as SocketMinimo;
    };
}
