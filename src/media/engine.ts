// Motor multimedia: stickers, imagen de sticker, audio MP3 de un video y descargas de YouTube (yt-dlp).
// - Cola propia con concurrencia limitada (no compite con los mensajes).
// - Si dos personas piden la MISMA conversión a la vez, se hace una sola vez (deduplicación por hash).
// - Límites de tamaño de entrada/salida, duración y tiempo. Se valida el tipo real del archivo.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CacheLRU } from '../core/cache.ts';
import { Planificador } from '../core/scheduler.ts';
import { correr, ErrorMedio, tipoPorFirma } from './ffmpeg.ts';
import { ponerMetadatosSticker } from './webp.ts';
import { exigirPublica } from '../core/red-publica.ts';

export interface OpcionesMedia {
    ffmpeg: string;
    ytdlp: string;
    concurrencia: number;
    maxEntradaMB: number;
    maxDescargaMB: number;
    maxDuracionS: number;
    dirTemporal: string;
}

export interface ResultadoDescarga {
    titulo: string;
    duracionS: number;
    archivo: Buffer;
    mimetype: string;
    /** Link de la carátula (miniatura de YouTube), si hay. */
    miniatura?: string;
    canal?: string;
    link?: string;
    vistas?: number;
    likes?: number;
    /** AAAAMMDD */
    fecha?: string;
}

const MB = 1024 * 1024;

/** Pokébola dibujada con ffmpeg (sin archivos extra): mitades que se sacuden y se separan, destello y el Pokémon. */
// Animación de captura (5 s, 30 fps): la Pokébola cae rebotando, se sacude 3 veces, brilla el botón, destello,
// las mitades salen volando, aparece un halo de luz y el Pokémon crece con un pequeño rebote. Destellos al final.
const D = 5;
const MITAD = (abajo: boolean) => {
    const y = abajo ? 'Y' : '(Y-150)';
    const borde = abajo ? 'lt(Y,9)' : 'gt(Y,140)';
    const color = abajo ? ['240', '240', '245'] : ['230', '30', '50'];
    const canal = (c: string) => `if(lt(hypot(X-150,${y}),22),255,if(lt(hypot(X-150,${y}),34),25,if(${borde},25,${c})))`;
    return `nullsrc=s=300x150:r=30:d=${D},format=rgba,geq=r='${canal(color[0]!)}':g='${canal(color[1]!)}':b='${canal(color[2]!)}':a='if(lt(hypot(X-150,${y}),148),255,if(lt(hypot(X-150,${y}),150),120,0))'`;
};
const XB = `106+if(between(t,0.6,1.8),20*sin(2*PI*2.5*(t-0.6))*(1.8-t),0)`;
const YB = `if(lt(t,0.6),-300+406*(t/0.6)*(t/0.6),if(lt(t,0.75),106-30*sin(PI*(t-0.6)/0.15),106))`;
const ABRE = 2.0;
const TAM = `420*min(1,(t-${ABRE})/0.45)*(1+0.12*sin(PI*min(1,(t-${ABRE})/0.45)))`;
const DESTELLOS = [[90, 110], [420, 90], [70, 380], [440, 400], [256, 60], [250, 460], [130, 250], [395, 250]]
    .map(([x, y], i) => `drawbox=x=${x}:y=${y}:w=8:h=8:color=white@0.95:t=fill:enable='gte(t,2.5)*lt(mod(t+${i * 0.13},0.6),0.25)'`).join(',');
const FILTRO_POKEBOLA = [
    `color=c=0x12061f:s=512x512:r=30:d=${D},format=rgba[fondo]`,
    `nullsrc=s=128x128:r=30:d=${D},format=rgba,geq=r=157:g=78:b=221:a='200*max(0,1-hypot(X-64,Y-64)/64)',scale=512:512[luz]`,
    `nullsrc=s=128x128:r=30:d=${D},format=rgba,geq=r=255:g=245:b=255:a='255*max(0,1-hypot(X-64,Y-64)/50)',scale=512:512,fade=t=in:st=${ABRE}:d=0.2:alpha=1[halo]`,
    `${MITAD(false)}[top]`,
    `${MITAD(true)}[bot]`,
    `nullsrc=s=24x24:r=30:d=${D},format=rgba,geq=r=255:g=255:b=180:a='if(lt(hypot(X-12,Y-12),11),255,0)',fade=t=in:st=1.75:d=0.1:alpha=1[boton]`,
    `[0:v]format=rgba,scale=w='max(2,${TAM})':h='max(2,${TAM})':eval=frame[poke]`,
    `color=c=white:s=512x512:r=30:d=${D},format=rgba,fade=t=in:st=${ABRE - 0.15}:d=0.15:alpha=1,fade=t=out:st=${ABRE}:d=0.6:alpha=1[flash]`,
    `[fondo][luz]overlay[a1]`,
    `[a1][halo]overlay=enable='gte(t,${ABRE})'[a2]`,
    `[a2][poke]overlay=x='(W-w)/2':y='(H-h)/2':eval=frame:enable='gte(t,${ABRE})'[a3]`,
    `[a3][top]overlay=x='${XB}':y='if(lt(t,${ABRE}),${YB},106-(t-${ABRE})*900)':eval=frame[a4]`,
    `[a4][bot]overlay=x='${XB}':y='if(lt(t,${ABRE}),${YB}+150,256+(t-${ABRE})*900)':eval=frame[a5]`,
    `[a5][boton]overlay=x='${XB}+138':y='${YB}+138':eval=frame:enable='between(t,1.75,${ABRE})'[a6]`,
    `[a6][flash]overlay,${DESTELLOS},format=yuv420p[v]`,
].join(';');

// Aparición de una carta (waifus): halo morado que late, la imagen crece desde el centro con rebote y destellos.
const TAM_C = `460*min(1,t/0.5)*(1+0.1*sin(PI*min(1,t/0.5)))`;
const FILTRO_REVELAR = [
    `color=c=0x12061f:s=512x512:r=30:d=4,format=rgba[fondo]`,
    `nullsrc=s=128x128:r=30:d=4,format=rgba,geq=r=199:g=125:b=255:a='(150+60*sin(2*PI*T))*max(0,1-hypot(X-64,Y-64)/64)',scale=512:512[luz]`,
    `[0:v]format=rgba,scale=460:460:force_original_aspect_ratio=decrease,pad=460:460:(ow-iw)/2:(oh-ih)/2:color=0x00000000,scale=w='max(2,${TAM_C})':h='max(2,${TAM_C})':eval=frame[carta]`,
    `color=c=white:s=512x512:r=30:d=4,format=rgba,fade=t=out:st=0:d=0.5:alpha=1[flash]`,
    `[fondo][luz]overlay[a1]`,
    `[a1][carta]overlay=x='(W-w)/2':y='(H-h)/2':eval=frame[a2]`,
    `[a2][flash]overlay,${DESTELLOS.replaceAll('gte(t,2.5)', 'gte(t,0.6)')},format=yuv420p[v]`,
].join(';');

interface InfoYt { title?: string; duration?: number; webpage_url?: string; thumbnail?: string; uploader?: string; channel?: string; view_count?: number; like_count?: number; upload_date?: string }

export class MotorMedia {
    #o: OpcionesMedia;
    #cola: Planificador;
    /** Fila aparte para YouTube y redes: una descarga larga no hace esperar a los stickers (que usan #cola). */
    #colaRed: Planificador;
    #enCurso = new Map<string, Promise<Buffer>>();
    #hechos = new CacheLRU<string, Buffer>({ max: 30, ttlMs: 5 * 60_000 });

    constructor(o: Partial<OpcionesMedia> = {}) {
        this.#o = {
            ffmpeg: o.ffmpeg ?? 'ffmpeg',
            ytdlp: o.ytdlp ?? 'yt-dlp',
            concurrencia: o.concurrencia ?? Math.max(1, Math.floor(os.availableParallelism() / 2)),
            maxEntradaMB: o.maxEntradaMB ?? 25,
            maxDescargaMB: o.maxDescargaMB ?? 100, // WhatsApp acepta audios/videos de hasta ~100 MB
            maxDuracionS: o.maxDuracionS ?? 90 * 60,
            dirTemporal: o.dirTemporal ?? os.tmpdir(),
        };
        this.#cola = new Planificador({ concurrencia: this.#o.concurrencia, limitesCola: [0, 0, 0, 50, 10] });
        // Descargar es casi todo esperar a la red (poca CPU): pueden ir varias a la vez.
        this.#colaRed = new Planificador({ concurrencia: Math.max(3, this.#o.concurrencia), limitesCola: [0, 0, 0, 40, 10] });
    }

    get estadisticas() {
        return { ...this.#cola.estadisticas(), concurrencia: this.#cola.concurrencia, enCache: this.#hechos.size, descargas: this.#colaRed.estadisticas() };
    }

    /** El gobernador baja o sube la concurrencia según la presión de memoria. */
    set concurrencia(n: number) {
        this.#cola.concurrencia = n;
    }

    /** Borra carpetas de trabajo que quedaron de un apagado a mitad de una descarga (más de 1 hora: nada dura tanto). */
    async limpiarTemporales(ahora = Date.now()): Promise<number> {
        let n = 0;
        for (const d of await fs.readdir(this.#o.dirTemporal)) {
            if (!/^nexus-(yt|media)-/.test(d)) continue;
            const ruta = path.join(this.#o.dirTemporal, d);
            const info = await fs.stat(ruta).catch(() => null);
            if (!info?.isDirectory() || ahora - info.mtimeMs < 3_600_000) continue;
            await fs.rm(ruta, { recursive: true, force: true });
            n++;
        }
        return n;
    }

    liberarCache(): void {
        this.#hechos.clear();
    }

    #validarEntrada(b: Buffer): ReturnType<typeof tipoPorFirma> {
        if (b.length > this.#o.maxEntradaMB * MB) throw new ErrorMedio('tamano', `El archivo pasa de ${this.#o.maxEntradaMB} MB`);
        const t = tipoPorFirma(b);
        if (t === 'desconocido') throw new ErrorMedio('formato', 'Formato no reconocido');
        return t;
    }

    /** Una sola conversión por (operación, contenido): las peticiones iguales comparten el resultado. */
    #unaVez(op: string, entrada: Buffer, hacer: (senal: AbortSignal) => Promise<Buffer>, timeoutMs: number): Promise<Buffer> {
        const clave = op + ':' + crypto.createHash('sha256').update(entrada).digest('hex');
        const listo = this.#hechos.get(clave);
        if (listo) return Promise.resolve(listo);
        const previa = this.#enCurso.get(clave);
        if (previa) return previa;
        const p = this.#cola.encolar({ prioridad: 3, nombre: op, timeoutMs, ejecutar: hacer })
            .then((r) => { if (r.length < 2 * MB) this.#hechos.set(clave, r); return r; })
            .finally(() => this.#enCurso.delete(clave));
        this.#enCurso.set(clave, p);
        return p;
    }

    /** Imagen, GIF o video corto → sticker WebP 512×512 (animado si es video/GIF), con pack y autor. */
    async sticker(entrada: Buffer, pack = 'Asuna Nexus', autor = '🌹'): Promise<Buffer> {
        const tipo = this.#validarEntrada(entrada);
        const animado = tipo === 'gif' || tipo === 'mp4' || tipo === 'webm';
        const webp = await this.#unaVez('sticker', entrada, async (senal) => {
            const escala = 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
            // Se prueba con calidad decreciente hasta que pese menos que el límite de WhatsApp.
            const limite = animado ? 1000 * 1024 : 500 * 1024;
            for (const calidad of animado ? [60, 40, 25] : [80, 60, 40]) {
                const args = ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0',
                    ...(animado ? ['-t', '6', '-vf', `fps=12,${escala}`, '-loop', '0', '-an', '-vcodec', 'libwebp_anim'] : ['-vf', escala, '-frames:v', '1', '-vcodec', 'libwebp']),
                    '-q:v', String(calidad), '-preset', 'default', '-f', 'webp', 'pipe:1'];
                const r = await this.#convertirConArchivo(entrada, tipo, args, senal);
                if (r.length <= limite) return r;
            }
            throw new ErrorMedio('tamano', 'No pude dejar el sticker bajo el tamaño que acepta WhatsApp');
        }, 60_000);
        return ponerMetadatosSticker(webp, pack, autor);
    }

    /** GIF → MP4 (WhatsApp muestra los "GIF" como video en bucle). Máx. 8 s, 480 px. */
    /** `ancho`: agranda (sin difuminar) GIF pequeños, como los sprites de Pokémon. */
    async gifAMp4(gif: Buffer, ancho?: number): Promise<Buffer> {
        const tipo = this.#validarEntrada(gif);
        if (tipo === 'mp4') return gif;
        if (tipo !== 'gif' && tipo !== 'webp') throw new ErrorMedio('formato', 'Eso no es un GIF');
        // Ancho y alto pares (libx264 lo exige) y MP4 normal con "faststart": WhatsApp no reproduce bien los fragmentados.
        const escala = ancho ? `scale=${Math.min(512, ancho) & ~1}:-2:flags=neighbor` : "scale='trunc(min(480,iw)/2)*2':'trunc(ow/a/2)*2'";
        return this.#unaVez('gifmp4' + (ancho ?? ''), gif, (senal) => this.#aMp4(gif,
            ['-t', '8', '-vf', `${escala},fps=15`, '-pix_fmt', 'yuv420p',
                '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-an'], senal), 30_000);
    }

    /**
     * Conversión con ffmpeg a medida (efectos de imagen, stickers de texto…). `args` usa pipe:0 y pipe:1.
     * Pasa por la misma cola, límites y "una sola vez" que las demás.
     */
    async transformar(op: string, entrada: Buffer, args: string[], timeoutMs = 30_000): Promise<Buffer> {
        const tipo = this.#validarEntrada(entrada);
        return this.#unaVez(op + ':' + args.join(' '), entrada, (senal) => this.#convertirConArchivo(entrada, tipo, ['-hide_banner', '-loglevel', 'error', ...args], senal), timeoutMs);
    }

    /**
     * Crea una imagen o un video SIN archivo de entrada (texto sobre color, tarjetas): ffmpeg con lavfi.
     * `clave` identifica el resultado para no repetir el mismo trabajo.
     */
    async generar(clave: string, args: string[], timeoutMs = 30_000): Promise<Buffer> {
        return this.#unaVez('gen', Buffer.from(clave + '\0' + args.join('\0')), (senal) => correr(this.#o.ffmpeg,
            ['-hide_banner', '-loglevel', 'error', ...args], { timeoutMs, maxSalida: 10 * MB, senal }), timeoutMs);
    }

    /** Busca en YouTube (sin descargar): título, duración y link de los primeros resultados. */
    async buscarYoutube(que: string, n = 5, senal?: AbortSignal): Promise<{ titulo: string; duracionS: number; url: string }[]> {
        const limpio = que.trim().slice(0, 120);
        if (!limpio) throw new ErrorMedio('formato', 'Falta qué buscar');
        return this.#colaRed.encolar({
            prioridad: 3, nombre: 'busqueda', timeoutMs: 45_000,
            ejecutar: async (s) => {
                const info = JSON.parse((await correr(this.#o.ytdlp, [...await this.#argsYt(), '--flat-playlist', '--dump-single-json', '--no-warnings', '--', `ytsearch${Math.min(n, 10)}:${limpio}`],
                    { timeoutMs: 40_000, maxSalida: 4 * MB, senal: senal ? AbortSignal.any([s, senal]) : s })).toString('utf8')) as { entries?: { title?: string; duration?: number; url?: string; id?: string }[] };
                return (info.entries ?? []).filter((e) => e.id || e.url).map((e) => ({
                    titulo: (e.title ?? 'Sin título').slice(0, 100), duracionS: Math.round(e.duration ?? 0), url: e.url?.startsWith('http') ? e.url : `https://www.youtube.com/watch?v=${e.id}`,
                }));
            },
        });
    }

    /**
     * Descarga un link de otra red (TikTok, Instagram, Facebook, X…) con yt-dlp, con los mismos límites.
     * Solo para contenido que el usuario tenga derecho a usar.
     */
    async descargarLink(url: string, senalExterna?: AbortSignal): Promise<ResultadoDescarga> {
        if (!/^https:\/\/[^\s]+$/i.test(url) || url.length > 500) throw new ErrorMedio('formato', 'Ese link no es válido');
        await exigirPublica(url);
        return this.#colaRed.encolar({
            prioridad: 3, nombre: 'descarga', timeoutMs: 180_000,
            ejecutar: async (senal) => {
                const unir = senalExterna ? AbortSignal.any([senal, senalExterna]) : senal;
                const info = JSON.parse((await correr(this.#o.ytdlp, [...await this.#argsYt(), '--no-playlist', '--dump-single-json', '--no-warnings', '--', url],
                    { timeoutMs: 40_000, maxSalida: 8 * MB, senal: unir })).toString('utf8')) as { title?: string; duration?: number };
                const duracion = Math.round(info.duration ?? 0);
                if (duracion > this.#o.maxDuracionS) throw new ErrorMedio('tamano', `Dura más de ${Math.round(this.#o.maxDuracionS / 60)} minutos`);
                const archivo = await correr(this.#o.ytdlp, [...await this.#argsYt(), '--no-playlist', '--no-warnings', '--max-filesize', `${this.#o.maxDescargaMB}M`,
                    '-f', 'best[ext=mp4][height<=720]/best[height<=720]/best', '-o', '-', '--', url],
                    { timeoutMs: 150_000, maxSalida: this.#o.maxDescargaMB * MB, senal: unir });
                if (!archivo.length) throw new ErrorMedio('tamano', 'El archivo es demasiado grande');
                return { titulo: (info.title ?? 'Sin título').slice(0, 120), duracionS: duracion, archivo, mimetype: 'video/mp4' };
            },
        });
    }

    /** Sticker → PNG. */
    async aImagen(webp: Buffer): Promise<Buffer> {
        if (this.#validarEntrada(webp) !== 'webp') throw new ErrorMedio('formato', 'Eso no es un sticker');
        return this.#unaVez('png', webp, (senal) => correr(this.#o.ffmpeg,
            ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-frames:v', '1', '-f', 'image2', '-vcodec', 'png', 'pipe:1'],
            { entrada: webp, timeoutMs: 20_000, maxSalida: 10 * MB, senal }), 20_000);
    }

    /** Video o audio → MP3 (128 kbps). */
    async aMp3(entrada: Buffer): Promise<Buffer> {
        const tipo = this.#validarEntrada(entrada);
        if (!['mp4', 'webm', 'ogg', 'mp3'].includes(tipo)) throw new ErrorMedio('formato', 'Necesito un video o un audio');
        return this.#unaVez('mp3', entrada, (senal) => this.#convertirConArchivo(entrada, tipo,
            ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-t', String(this.#o.maxDuracionS), '-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3', 'pipe:1'], senal), 120_000);
    }

    /** Sonido para un sticker: Ogg Opus, máximo 30 s y muy por debajo de 1 MB (límites de WhatsApp). */
    async aSonidoSticker(entrada: Buffer): Promise<Buffer> {
        const tipo = this.#validarEntrada(entrada);
        if (!['mp4', 'webm', 'ogg', 'mp3'].includes(tipo)) throw new ErrorMedio('formato', 'Necesito un video o un audio');
        return this.#unaVez('sonido', entrada, (senal) => this.#convertirConArchivo(entrada, tipo,
            ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-t', '30', '-ac', '1', '-c:a', 'libopus', '-b:a', '64k', '-f', 'ogg', 'pipe:1'], senal), 120_000);
    }

    /**
     * MP4 necesita poder "saltar" dentro del archivo, cosa que un pipe no permite: para MP4 se usa un archivo
     * temporal que se borra siempre al terminar. Para el resto basta con stdin.
     */
    async #convertirConArchivo(entrada: Buffer, tipo: string, args: string[], senal: AbortSignal): Promise<Buffer> {
        if (tipo !== 'mp4') return correr(this.#o.ffmpeg, args, { entrada, timeoutMs: 60_000, maxSalida: 20 * MB, senal });
        const dir = await fs.mkdtemp(path.join(this.#o.dirTemporal, 'nexus-media-'));
        const archivo = path.join(dir, 'entrada.mp4');
        try {
            await fs.writeFile(archivo, entrada, { mode: 0o600 });
            const conArchivo = args.map((a) => (a === 'pipe:0' ? archivo : a));
            return await correr(this.#o.ffmpeg, conArchivo, { timeoutMs: 60_000, maxSalida: 20 * MB, senal });
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    }

    /**
     * Animación de captura: una Pokébola se sacude, destella, se abre y aparece el Pokémon (imagen PNG en alta).
     * 512×512, 4 s, MP4 normal (se manda como GIF).
     */
    async pokebola(png: Buffer): Promise<Buffer> {
        const tipo = this.#validarEntrada(png);
        if (tipo !== 'png') throw new ErrorMedio('formato', 'La imagen debe ser PNG');
        return this.#unaVez('pokebola', png, async (senal) => {
            const dir = await fs.mkdtemp(path.join(this.#o.dirTemporal, 'nexus-media-'));
            const salida = path.join(dir, 'salida.mp4');
            const entrada = path.join(dir, 'poke.png');
            try {
                await fs.writeFile(entrada, png, { mode: 0o600 });
                await correr(this.#o.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-loop', '1', '-t', String(D), '-i', entrada, '-filter_complex', FILTRO_POKEBOLA,
                    '-map', '[v]', '-t', String(D), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', '-f', 'mp4', '-y', salida],
                    { timeoutMs: 50_000, maxSalida: 1 * MB, senal });
                return await fs.readFile(salida);
            } finally {
                await fs.rm(dir, { recursive: true, force: true });
            }
        }, 55_000);
    }

    /** Animación de aparición para una imagen (PNG/JPG/WebP): halo, crece con rebote y destellos. 4 s, MP4. */
    async revelar(img: Buffer): Promise<Buffer> {
        const tipo = this.#validarEntrada(img);
        if (!['png', 'jpg', 'webp'].includes(tipo)) throw new ErrorMedio('formato', 'Debe ser una imagen');
        return this.#unaVez('revelar', img, async (senal) => {
            const dir = await fs.mkdtemp(path.join(this.#o.dirTemporal, 'nexus-media-'));
            const salida = path.join(dir, 'salida.mp4');
            const entrada = path.join(dir, 'img.' + tipo);
            try {
                await fs.writeFile(entrada, img, { mode: 0o600 });
                await correr(this.#o.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-loop', '1', '-t', '4', '-i', entrada, '-filter_complex', FILTRO_REVELAR,
                    '-map', '[v]', '-t', '4', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', '-f', 'mp4', '-y', salida],
                    { timeoutMs: 50_000, maxSalida: 1 * MB, senal });
                return await fs.readFile(salida);
            } finally {
                await fs.rm(dir, { recursive: true, force: true });
            }
        }, 55_000);
    }

    /** Convierte a un MP4 normal (con índice al inicio). La salida va a un archivo temporal que se borra siempre. */
    async #aMp4(entrada: Buffer, args: string[], senal: AbortSignal): Promise<Buffer> {
        const dir = await fs.mkdtemp(path.join(this.#o.dirTemporal, 'nexus-media-'));
        const salida = path.join(dir, 'salida.mp4');
        try {
            await correr(this.#o.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', ...args, '-movflags', '+faststart', '-f', 'mp4', '-y', salida],
                { entrada, timeoutMs: 30_000, maxSalida: 1 * MB, senal });
            const r = await fs.readFile(salida);
            if (r.length > 10 * MB) throw new ErrorMedio('tamano', 'El GIF quedó muy pesado');
            return r;
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    }

    #cookies: string | null = null;
    #extraYt: string[] | null = null;
    /** Archivo cookies.txt de YouTube (desde la app) o null. */
    fijarCookies(ruta: string | null): void { this.#cookies = ruta; }

    /** Argumentos comunes de yt-dlp: cookies y, si esta versión lo soporta, Node como motor de JavaScript de YouTube. */
    async #argsYt(): Promise<string[]> {
        if (this.#extraYt === null) {
            try {
                const ayuda = (await correr(this.#o.ytdlp, ['--help'], { timeoutMs: 15_000, maxSalida: 2 * MB })).toString('utf8');
                this.#extraYt = ayuda.includes('--js-runtimes') ? ['--js-runtimes', 'node'] : [];
            } catch { this.#extraYt = []; }
        }
        return [...this.#extraYt, ...(this.#cookies ? ['--cookies', this.#cookies] : [])];
    }

    /** Cambia la duración máxima (desde los ajustes de la app). */
    fijarMaxDuracion(segundos: number): void { this.#o.maxDuracionS = Math.max(60, Math.min(4 * 3600, Math.round(segundos))); }

    /**
     * Busca y descarga de YouTube con yt-dlp. `que` es un link de YouTube o una búsqueda.
     * Se respeta un límite de duración y de tamaño. Solo para contenido que el usuario tenga derecho a usar.
     */
    async descargar(que: string, formato: 'audio' | 'video', senalExterna?: AbortSignal): Promise<ResultadoDescarga> {
        const limpio = que.trim().slice(0, 200);
        if (!limpio) throw new ErrorMedio('formato', 'Falta qué buscar');
        const esLink = /^https?:\/\/(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(limpio);
        if (/^https?:\/\//i.test(limpio) && !esLink) throw new ErrorMedio('formato', 'Solo acepto links de YouTube');
        const objetivo = esLink ? limpio : `ytsearch1:${limpio}`;
        return this.#colaRed.encolar({
            prioridad: 3, nombre: 'descarga', timeoutMs: 12 * 60_000, // lo largo tarda lo que tenga que tardar
            ejecutar: async (senal) => {
                const unir = senalExterna ? AbortSignal.any([senal, senalExterna]) : senal;
                // UNA sola llamada a YouTube: busca, revisa la duración (antes de bajar) y descarga a un archivo temporal.
                // Al final imprime los datos del video (JSON). Antes eran dos llamadas: la mitad del tiempo.
                const dir = await fs.mkdtemp(path.join(this.#o.dirTemporal, 'nexus-yt-'));
                try {
                    const f = formato === 'audio'
                        ? ['-f', 'bestaudio[ext=m4a]/bestaudio', '-x', '--audio-format', 'm4a']
                        : ['-f', 'best[ext=mp4][height<=480]/best[height<=480]/best'];
                    // YouTube a veces responde 403 a una forma de pedir el video y no a otra (cookies, cliente).
                    // Se prueba en orden y se usa la primera que funcione.
                    const formas = [await this.#argsYt(), [], ['--extractor-args', 'youtube:player_client=tv,web_safari,android_vr'],
                        ['--extractor-args', 'youtube:player_client=ios,mweb']];
                    let salida = '';
                    for (let i = 0; i < formas.length; i++) {
                        try {
                            salida = (await correr(this.#o.ytdlp, [...formas[i]!, '--no-playlist', '--no-warnings', '--no-progress',
                                '--match-filter', `duration <= ${this.#o.maxDuracionS}`, '--max-filesize', `${this.#o.maxDescargaMB}M`, ...f,
                                '-o', path.join(dir, 'archivo.%(ext)s'), '--no-simulate', '--print', 'after_move:%()j', '--', objetivo],
                            { timeoutMs: 11 * 60_000, maxSalida: 8 * MB, senal: unir })).toString('utf8').trim();
                            break;
                        } catch (e) {
                            const bloqueo = /403|forbidden|sign in|not a bot|unable to download|requested format/i.test(String((e as Error).message));
                            if (!bloqueo || i === formas.length - 1 || unir.aborted) throw e;
                            for (const a of await fs.readdir(dir)) await fs.rm(path.join(dir, a), { force: true }); // restos a medias
                        }
                    }
                    const linea = salida.split('\n').filter((l) => l.startsWith('{')).pop();
                    if (!linea) throw new ErrorMedio('tamano', `No encontré resultados o dura más de ${Math.round(this.#o.maxDuracionS / 60)} minutos`);
                    const e = JSON.parse(linea) as InfoYt & { filepath?: string };
                    const archivos = await fs.readdir(dir);
                    if (!archivos.length) throw new ErrorMedio('tamano', 'El archivo es demasiado grande');
                    const archivo = await fs.readFile(path.join(dir, archivos[0]!));
                    if (!archivo.length || archivo.length > this.#o.maxDescargaMB * MB) throw new ErrorMedio('tamano', 'El archivo es demasiado grande');
                    const duracion = Math.round(e.duration ?? 0);
                    return { titulo: (e.title ?? 'Sin título').slice(0, 120), duracionS: duracion, archivo, mimetype: formato === 'audio' ? 'audio/mp4' : 'video/mp4', miniatura: e.thumbnail, canal: (e.channel ?? e.uploader)?.slice(0, 60), link: e.webpage_url, vistas: e.view_count, likes: e.like_count, fecha: e.upload_date };
                } finally {
                    await fs.rm(dir, { recursive: true, force: true });
                }
            },
        });
    }
}
