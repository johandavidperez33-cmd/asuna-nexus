// Ejecuta programas externos (ffmpeg, yt-dlp) con límites: tiempo máximo, tamaño máximo de salida
// y cancelación. La entrada entra por stdin y la salida sale por stdout (streams), sin archivos
// intermedios cuando se puede. Si se pasa del límite, el proceso se mata y no se acumula nada más en RAM.

import { spawn } from 'node:child_process';

export class ErrorMedio extends Error {
    readonly codigo: 'tiempo' | 'tamano' | 'formato' | 'proceso' | 'cancelado' | 'no_instalado';
    constructor(codigo: ErrorMedio['codigo'], mensaje: string) {
        super(mensaje);
        this.name = 'ErrorMedio';
        this.codigo = codigo;
    }
}

export interface OpcionesProceso {
    entrada?: Buffer;
    timeoutMs: number;
    maxSalida: number;
    senal?: AbortSignal;
}

/** Corre `programa args` y devuelve su stdout. Nunca deja procesos vivos al terminar o fallar. */
export function correr(programa: string, args: string[], o: OpcionesProceso): Promise<Buffer> {
    return new Promise((ok, no) => {
        if (o.senal?.aborted) return no(new ErrorMedio('cancelado', 'cancelado'));
        const hijo = spawn(programa, args, { stdio: ['pipe', 'pipe', 'pipe'] });
        const partes: Buffer[] = [];
        let total = 0;
        let err = '';
        let terminado = false;
        const fin = (e: Error | null, r?: Buffer) => {
            if (terminado) return;
            terminado = true;
            clearTimeout(reloj);
            o.senal?.removeEventListener('abort', alAbortar);
            if (hijo.exitCode === null) hijo.kill('SIGKILL');
            if (e) no(e); else ok(r!);
        };
        const alAbortar = () => fin(new ErrorMedio('cancelado', 'cancelado'));
        o.senal?.addEventListener('abort', alAbortar, { once: true });
        const reloj = setTimeout(() => fin(new ErrorMedio('tiempo', `${programa} tardó más de ${o.timeoutMs} ms`)), o.timeoutMs);

        hijo.on('error', (e: NodeJS.ErrnoException) => fin(e.code === 'ENOENT'
            ? new ErrorMedio('no_instalado', `${programa} no está instalado`) : new ErrorMedio('proceso', e.message)));
        hijo.stdout.on('data', (c: Buffer) => {
            total += c.length;
            if (total > o.maxSalida) return fin(new ErrorMedio('tamano', `El resultado pasa de ${Math.round(o.maxSalida / 1048576)} MB`));
            partes.push(c);
        });
        hijo.stderr.on('data', (c: Buffer) => { if (err.length < 4000) err += c.toString('utf8'); });
        hijo.on('close', (codigo) => {
            if (codigo === 0) fin(null, Buffer.concat(partes));
            else fin(new ErrorMedio('proceso', `${programa} terminó con código ${codigo}: ${err.trim().split('\n').slice(-2).join(' ').slice(0, 300)}`));
        });
        hijo.stdin.on('error', () => { /* el proceso cerró stdin antes de tiempo: lo reporta 'close' */ });
        if (o.entrada) hijo.stdin.end(o.entrada); else hijo.stdin.end();
    });
}

/** Tipo real del archivo por sus primeros bytes (no se confía en la extensión ni en lo que dice el mensaje). */
export function tipoPorFirma(b: Buffer): 'jpg' | 'png' | 'webp' | 'gif' | 'mp4' | 'webm' | 'ogg' | 'mp3' | 'desconocido' {
    if (b.length < 12) return 'desconocido';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
    if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
    if (b.toString('ascii', 0, 4) === 'GIF8') return 'gif';
    if (b.toString('ascii', 4, 8) === 'ftyp') return 'mp4';
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
    if (b.toString('ascii', 0, 4) === 'OggS') return 'ogg';
    if (b.toString('ascii', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)) return 'mp3';
    return 'desconocido';
}
