// Bóveda de credenciales de WhatsApp: guarda el estado de autenticación de cada sesión en su propio
// archivo SQLite, con CADA valor cifrado (AES-256-GCM).
// - Llave maestra: NEXUS_CLAVE_BOVEDA (32 bytes en base64), fuera de la carpeta de datos.
// - Cada sesión usa una llave propia derivada con HKDF (si se filtra una, no sirve para las demás).
// - El "dato adicional autenticado" (AAD) ata cada valor a su sesión, tipo e id: copiar un valor
//   cifrado de una fila o sesión a otra hace que el descifrado falle.
// - Escrituras en una transacción (todo o nada).

import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { BufferJSON, initAuthCreds, proto, type AuthenticationCreds, type AuthenticationState, type SignalDataSet, type SignalDataTypeMap } from 'baileys';

export function llaveSesion(maestra: Buffer, sesionId: string): Buffer {
    return Buffer.from(crypto.hkdfSync('sha256', maestra, Buffer.from('asuna-nexus'), Buffer.from('sesion:' + sesionId), 32));
}

export function cifrar(llave: Buffer, texto: string, aad: string): Buffer {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', llave, iv);
    c.setAAD(Buffer.from(aad));
    const cuerpo = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), cuerpo]);
}

export function descifrar(llave: Buffer, dato: Buffer, aad: string): string {
    const d = crypto.createDecipheriv('aes-256-gcm', llave, dato.subarray(0, 12));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(dato.subarray(12, 28));
    return Buffer.concat([d.update(dato.subarray(28)), d.final()]).toString('utf8');
}

export function leerLlaveMaestra(crudo: string | undefined): Buffer | null {
    if (!crudo) return null;
    const b = Buffer.from(crudo, 'base64');
    if (b.length !== 32) throw new Error('NEXUS_CLAVE_BOVEDA debe ser de 32 bytes en base64 (usa: node herramientas/clave.ts)');
    return b;
}

export async function usarAuthCifrado(ruta: string, sesionId: string, maestra: Buffer): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void>; close: () => void }> {
    const llave = llaveSesion(maestra, sesionId);
    const db = new DatabaseSync(ruta);
    // Si algo falla al abrir (llave equivocada, archivo dañado), no se deja el archivo abierto: se reintenta muchas veces.
    try { return preparar(db, sesionId, llave); } catch (e) { db.close(); throw e; }
}

function preparar(db: DatabaseSync, sesionId: string, llave: Buffer): { state: AuthenticationState; saveCreds: () => Promise<void>; close: () => void } {
    db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;
        PRAGMA cache_size = -256; PRAGMA wal_autocheckpoint = 128; PRAGMA journal_size_limit = 524288;
        CREATE TABLE IF NOT EXISTS boveda (tipo TEXT NOT NULL, id TEXT NOT NULL, valor BLOB NOT NULL, PRIMARY KEY (tipo, id)) STRICT, WITHOUT ROWID;`);
    const leer = db.prepare('SELECT valor FROM boveda WHERE tipo = ? AND id = ?');
    const poner = db.prepare('INSERT INTO boveda(tipo, id, valor) VALUES(?, ?, ?) ON CONFLICT(tipo, id) DO UPDATE SET valor = excluded.valor');
    const quitar = db.prepare('DELETE FROM boveda WHERE tipo = ? AND id = ?');
    const aad = (tipo: string, id: string) => `${sesionId}|${tipo}|${id}`;

    const obtener = (tipo: string, id: string): unknown => {
        const f = leer.get(tipo, id) as { valor: Uint8Array } | undefined;
        if (!f) return undefined;
        return JSON.parse(descifrar(llave, Buffer.from(f.valor), aad(tipo, id)), BufferJSON.reviver);
    };
    const guardar = (tipo: string, id: string, valor: unknown) => {
        poner.run(tipo, id, cifrar(llave, JSON.stringify(valor, BufferJSON.replacer), aad(tipo, id)));
    };

    const creds: AuthenticationCreds = (obtener('creds', '') as AuthenticationCreds | undefined) ?? initAuthCreds();
    let cerrado = false;

    const state: AuthenticationState = {
        creds,
        keys: {
            get: async <T extends keyof SignalDataTypeMap>(tipo: T, ids: string[]) => {
                const r: { [id: string]: SignalDataTypeMap[T] } = {};
                for (const id of ids) {
                    let v = obtener(tipo, id);
                    if (v === undefined) continue;
                    if (tipo === 'app-state-sync-key') v = proto.Message.AppStateSyncKeyData.fromObject(v as object);
                    r[id] = v as SignalDataTypeMap[T];
                }
                return r;
            },
            set: async (datos: SignalDataSet) => {
                if (cerrado) return;
                db.exec('BEGIN IMMEDIATE');
                try {
                    for (const tipo of Object.keys(datos) as (keyof SignalDataSet)[]) {
                        for (const [id, v] of Object.entries(datos[tipo] ?? {})) {
                            if (v === null || v === undefined) quitar.run(tipo, id); else guardar(tipo, id, v);
                        }
                    }
                    db.exec('COMMIT');
                } catch (e) {
                    db.exec('ROLLBACK');
                    throw e;
                }
            },
            clear: async () => { if (!cerrado) db.exec("DELETE FROM boveda WHERE tipo <> 'creds'"); },
        },
    };
    return {
        state,
        saveCreds: async () => { if (!cerrado) guardar('creds', '', state.creds); },
        close: () => { if (!cerrado) { cerrado = true; db.close(); } },
    };
}
