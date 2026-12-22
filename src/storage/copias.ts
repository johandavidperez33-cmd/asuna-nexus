// Copias de seguridad verificadas: base principal + credenciales de sesiones (incremental: solo las que cambiaron).
// Usa la API de backup de SQLite: es consistente aunque el bot esté encendido escribiendo.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { DatabaseSync, backup } from 'node:sqlite';

export interface Copia { nombre: string; bytes: number; instante: number }

async function copiarVerificado(origen: string, destino: string): Promise<void> {
    const db = new DatabaseSync(origen, { readOnly: true });
    try { await backup(db, destino); } finally { db.close(); }
    const prueba = new DatabaseSync(destino, { readOnly: true });
    try {
        const r = prueba.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
        if (r.integrity_check !== 'ok') throw new Error(`copia dañada (${path.basename(origen)}): ${r.integrity_check}`);
    } finally { prueba.close(); }
}

/** Hace una copia en <datos>/copias/AAAAMMDD-HHMMSS/. Devuelve cuántas sesiones copió (las que cambiaron). */
export async function hacerCopia(dirDatos: string, diasRetencion = 14): Promise<{ carpeta: string; sesiones: number; omitidas: number }> {
    const raiz = path.join(dirDatos, 'copias');
    fs.mkdirSync(raiz, { recursive: true, mode: 0o700 });
    const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14).replace(/(\d{8})(\d{6})/, '$1-$2');
    const carpeta = path.join(raiz, sello);
    fs.mkdirSync(path.join(carpeta, 'sesiones'), { recursive: true, mode: 0o700 });
    await copiarVerificado(path.join(dirDatos, 'nexus.db'), path.join(carpeta, 'nexus.db'));

    // Incremental: se compara con la fecha de la última copia guardada de cada sesión.
    const indice = path.join(raiz, 'indice-sesiones.json');
    let ultimas: Record<string, number> = {};
    try { ultimas = JSON.parse(fs.readFileSync(indice, 'utf8')) as Record<string, number>; } catch { /* primera vez */ }
    let sesiones = 0, omitidas = 0;
    // Una sesión sin cambios solo se salta si su copia sigue en una carpeta que no se va a borrar por vieja.
    const vencida = (p: string) => Date.now() - fs.statSync(p).mtimeMs > diasRetencion * 86_400_000;
    const vigentes = fs.readdirSync(raiz).filter((d) => /^\d{8}-\d{6}$/.test(d)).map((d) => path.join(raiz, d)).filter((p) => !vencida(p));
    const guardadas = new Set<string>();
    for (const p of vigentes) { const s = path.join(p, 'sesiones'); if (fs.existsSync(s)) for (const f of fs.readdirSync(s)) guardadas.add(f); }
    const dirSes = path.join(dirDatos, 'sesiones');
    for (const f of fs.existsSync(dirSes) ? fs.readdirSync(dirSes) : []) {
        if (!f.endsWith('.db')) continue;
        const ruta = path.join(dirSes, f);
        const cambio = Math.max(fs.statSync(ruta).mtimeMs, fs.existsSync(ruta + '-wal') ? fs.statSync(ruta + '-wal').mtimeMs : 0);
        if (ultimas[f] && ultimas[f]! >= cambio && guardadas.has(f)) { omitidas++; continue; }
        await copiarVerificado(ruta, path.join(carpeta, 'sesiones', f));
        ultimas[f] = cambio;
        sesiones++;
    }
    fs.writeFileSync(indice + '.tmp', JSON.stringify(ultimas), { mode: 0o600 });
    fs.renameSync(indice + '.tmp', indice); // escritura atómica

    for (const d of fs.readdirSync(raiz)) {
        const p = path.join(raiz, d);
        if (/^\d{8}-\d{6}$/.test(d) && vencida(p)) fs.rmSync(p, { recursive: true, force: true });
    }
    // Al final: una carpeta con resumen es una copia completa, y listar no tiene que medir miles de archivos.
    fs.writeFileSync(path.join(carpeta, RESUMEN), JSON.stringify({ bytes: pesar(carpeta), instante: Date.now() }), { mode: 0o600 });
    return { carpeta, sesiones, omitidas };
}

const RESUMEN = 'resumen.json';
const pesar = (d: string): number => fs.readdirSync(d, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? pesar(path.join(d, f.name)) : fs.statSync(path.join(d, f.name)).size), 0);

/** Igual que hacerCopia, pero en otro hilo: revisar la integridad de la base no congela a los bots. */
export function hacerCopiaAparte(dirDatos: string, diasRetencion = 14): Promise<{ carpeta: string; sesiones: number; omitidas: number }> {
    return new Promise((ok, no) => {
        const w = new Worker(new URL('./copias-hilo.ts', import.meta.url), { workerData: { dirDatos, diasRetencion } });
        w.once('message', (m: { r?: Awaited<ReturnType<typeof hacerCopia>>; error?: string }) => { if (m.r) ok(m.r); else no(new Error(m.error)); });
        w.once('error', no);
        w.once('exit', (c) => no(new Error(`el hilo de copias terminó antes de tiempo (${c})`)));
    });
}

/** Espacio libre suficiente: el doble de lo que pesan hoy la base y las sesiones, y nunca menos de 256 MB. */
export function hayEspacioParaCopia(dirDatos: string, libre?: number): boolean {
    const f = fs.statfsSync(dirDatos);
    const base = path.join(dirDatos, 'nexus.db'), ses = path.join(dirDatos, 'sesiones');
    return (libre ?? f.bavail * f.bsize) > Math.max(2 ** 28, 2 * ((fs.existsSync(base) ? fs.statSync(base).size : 0) + (fs.existsSync(ses) ? pesar(ses) : 0)));
}

export function listarCopias(dirDatos: string): Copia[] {
    const raiz = path.join(dirDatos, 'copias');
    if (!fs.existsSync(raiz)) return [];
    return fs.readdirSync(raiz).filter((d) => /^\d{8}-\d{6}$/.test(d)).sort().reverse().slice(0, 50).map((d) => {
        const p = path.join(raiz, d);
        try { return { nombre: d, ...JSON.parse(fs.readFileSync(path.join(p, RESUMEN), 'utf8')) as { bytes: number; instante: number } }; } catch { /* copia de una versión anterior o a medias */ }
        return { nombre: d, bytes: pesar(p), instante: fs.statSync(p).mtimeMs };
    });
}
