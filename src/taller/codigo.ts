// La pestaña "Código": lo que cambió en la copia, los archivos y el registro del bot. Solo lectura.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { corto, ErrorHttp, OBJETO, texto } from './comun.ts';

const correr = promisify(execFile);
const MAX = 300 * 1024;

export interface Cambio { ruta: string; mas: number; menos: number; nuevo: boolean }

export class Codigo {
    readonly #copia: string;
    readonly #rama: string;
    /** `rama` es la que usa el bot en vivo: los cambios se cuentan desde ahí. */
    constructor(copia: string, rama: string) { this.#copia = copia; this.#rama = rama; }

    async cambios(): Promise<{ rama: string; archivos: Cambio[] }> {
        const base = await this.#base();
        const [numeros, sueltos, rama] = await Promise.all([this.#git('diff', '--numstat', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', base), this.#sueltos(), this.#git('branch', '--show-current')]);
        const archivos = numeros.split('\0').filter(Boolean).map((l) => {
            const [mas, menos, ...ruta] = l.split('\t');
            return { ruta: ruta.join('\t'), mas: Number(mas) || 0, menos: Number(menos) || 0, nuevo: false };
        });
        for (const ruta of sueltos) archivos.push({ ruta, mas: 0, menos: 0, nuevo: true });
        return { rama: rama.trim(), archivos };
    }

    async cambio(ruta: string): Promise<{ texto: string; cortado: boolean }> {
        const sueltos = await this.#sueltos();
        const t = sueltos.includes(ruta) ? (await this.archivo(ruta)).texto.split('\n').map((l) => `+${l}`).join('\n')
            : await this.#git('diff', '--no-renames', '--no-ext-diff', '--no-textconv', await this.#base(), '--', `:(literal)${ruta}`);
        return { texto: t.slice(0, 60_000), cortado: t.length > 60_000 };
    }

    async archivos(): Promise<string[]> { return (await this.#git('ls-files', '-z', '-co', '--exclude-standard')).split('\0').filter(Boolean).sort(); }

    async archivo(ruta: string): Promise<{ texto: string }> {
        // Solo lo que git conoce: así no se abre un enlace que salga de la copia ni un archivo ignorado (claves).
        if (!(await this.archivos()).includes(ruta)) throw new ErrorHttp(404, 'Ese archivo no existe');
        let real: string, s: fs.Stats;
        try { real = fs.realpathSync(path.join(this.#copia, ruta)); s = fs.statSync(real); } catch { throw new ErrorHttp(404, 'Ese archivo ya no existe'); }
        if (!real.startsWith(fs.realpathSync(this.#copia) + path.sep) || !s.isFile()) throw new ErrorHttp(403, 'Ese archivo no se puede abrir');
        if (s.size > MAX) throw new ErrorHttp(413, 'Es muy grande para verlo aquí');
        const b = await fs.promises.readFile(real);
        if (b.includes(0)) throw new ErrorHttp(415, 'No es un archivo de texto');
        return { texto: b.toString('utf8') };
    }

    async #sueltos(): Promise<string[]> { return (await this.#git('ls-files', '-z', '-o', '--exclude-standard')).split('\0').filter(Boolean); }
    async #base(): Promise<string> { return (await this.#git('merge-base', 'HEAD', this.#rama).catch(() => 'HEAD')).trim(); }
    async #git(...args: string[]): Promise<string> {
        const { stdout } = await correr('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', ...args], { cwd: this.#copia, timeout: 10_000, maxBuffer: 16 * 1024 * 1024, env: { PATH: process.env.PATH, HOME: process.env.HOME, GIT_OPTIONAL_LOCKS: '0' } });
        return stdout;
    }
}

const NIVELES: Record<number, string> = { 10: 'detalle', 20: 'detalle', 30: 'info', 40: 'aviso', 50: 'error', 60: 'grave' };
/** Una línea del registro del bot, solo con hora, nivel y mensaje: lo demás puede traer números de personas. */
export function lineaRegistro(l: string): { t: number; nivel: string; texto: string } | null {
    if (!l.trim()) return null;
    try {
        const j = OBJETO(JSON.parse(l));
        if (typeof j.level === 'number') return { t: Number(j.time) || 0, nivel: NIVELES[j.level] ?? 'info', texto: corto(texto(j.msg), 300) };
    } catch { /* no es del bot: sale tal cual */ }
    return { t: 0, nivel: 'info', texto: corto(l, 300) };
}
export async function registro(servicio: string): Promise<{ t: number; nivel: string; texto: string }[]> {
    const { stdout } = await correr('journalctl', ['-u', servicio, '-n', '200', '-o', 'cat', '--no-pager'], { timeout: 10_000, maxBuffer: 16 * 1024 * 1024 });
    return stdout.split('\n').map(lineaRegistro).filter((x) => x !== null);
}
