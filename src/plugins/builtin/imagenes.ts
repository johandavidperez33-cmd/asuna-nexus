// Stickers e imágenes con ffmpeg: #s [texto], #ttp, #attp, #brat, #qc, #drake, #tweet, efectos (#blur, #gris,
// #pixelar, #carcel, #rip, #wasted, #trigger, #petpet), #hd, #togif, #wm, #ss, #sr, #emojimix y #pdf.
import type { Contexto } from '../runtime.ts';
import { arroba, traer, Partidas } from '../lib/comun.ts';
import { ponerMetadatosSticker } from '../../media/webp.ts';

const P = (ctx: Contexto) => ctx.prefijo;
const FUENTE = process.env.NEXUS_FUENTE || '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const FUENTE_NORMAL = process.env.NEXUS_FUENTE_NORMAL || '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const packDe = (ctx: Contexto) => ctx.db.dato<string>('packNombre', ctx.remitente, '') || 'Asuna Nexus';

/** Texto seguro para drawtext: sin comillas ni barras (rompen el filtro), sin saltos raros. */
const seguro = (s: string) => s.replace(/['\\]/g, '’').replace(/:/g, '∶').replace(/[\r\t]/g, ' ').replace(/[^\S\n]+/g, ' ');

/** Parte el texto en líneas de máx. `ancho` caracteres. */
export function partir(texto: string, ancho: number, maxLineas = 8): string[] {
    const lineas: string[] = [];
    for (const parrafo of texto.split('\n')) {
        let l = '';
        for (const w of parrafo.split(' ')) {
            const pedazos = w.match(new RegExp(`.{1,${ancho}}`, 'g')) ?? [''];
            for (const p of pedazos) {
                if (!l) l = p;
                else if ((l + ' ' + p).length <= ancho) l += ' ' + p;
                else { lineas.push(l); l = p; }
            }
        }
        lineas.push(l);
    }
    return lineas.slice(0, maxLineas);
}

/** Filtros drawtext, una línea centrada cada vez. */
function lineasCentradas(lineas: string[], o: { tam: number; color: string; y0?: number; fuente?: string; borde?: string; x?: string }): string {
    const alto = o.tam * 1.2;
    const y0 = o.y0 !== undefined ? String(o.y0) : `(h-${Math.round(alto * lineas.length)})/2`;
    return lineas.map((l, i) => `drawtext=fontfile=${o.fuente ?? FUENTE}:expansion=none:text='${seguro(l)}':fontsize=${o.tam}:fontcolor=${o.color}`
        + `${o.borde ? `:borderw=4:bordercolor=${o.borde}` : ''}:x=${o.x ?? '(w-text_w)/2'}:y=${y0}+${Math.round(i * alto)}`).join(',');
}

const tamPara = (texto: string, base = 512) => (texto.length < 8 ? Math.round(base / 5) : texto.length < 20 ? Math.round(base / 7) : texto.length < 50 ? Math.round(base / 10) : Math.round(base / 14));
const anchoPara = (tam: number, base = 512) => Math.max(6, Math.floor(base / (tam * 0.62)));

async function png(ctx: Contexto, clave: string, fondo: string, filtro: string, tam = '512x512'): Promise<Buffer> {
    return ctx.servicios.media.generar(clave, ['-f', 'lavfi', '-i', `color=c=${fondo}:s=${tam}:d=1`, '-vf', filtro, '-frames:v', '1', '-f', 'image2', '-vcodec', 'png', 'pipe:1']);
}

export async function stickerDeTexto(ctx: Contexto, texto: string, estilo: 'blanco' | 'color' | 'brat'): Promise<void> {
    const t = texto.slice(0, 120);
    const tam = tamPara(t);
    const lineas = partir(estilo === 'brat' ? t.toLowerCase() : t, anchoPara(tam));
    const fondo = estilo === 'brat' ? '0x8ACE00' : 'black@0.0';
    const color = estilo === 'brat' ? 'black' : estilo === 'color' ? ['0xFF3B30', '0x34C759', '0x007AFF', '0xFF9500', '0xAF52DE', '0xFF2D55'][t.length % 6]! : 'white';
    const filtro = 'format=rgba,' + lineasCentradas(lineas, { tam, color, borde: estilo === 'brat' ? undefined : 'black', fuente: estilo === 'brat' ? FUENTE_NORMAL : FUENTE });
    const imagen = await png(ctx, estilo + t, fondo, filtro);
    await ctx.enviar({ sticker: await ctx.servicios.media.sticker(imagen, packDe(ctx), ctx.nombre || 'Asuna') });
}

async function attp(ctx: Contexto, texto: string): Promise<void> {
    const t = texto.slice(0, 60);
    const tam = tamPara(t);
    const filtro = lineasCentradas(partir(t, anchoPara(tam)), { tam, color: '0xFF0000', borde: 'white' }) + ',hue=h=t*240,format=yuv420p';
    const mp4 = await ctx.servicios.media.generar('attp' + t, ['-f', 'lavfi', '-i', 'color=c=black:s=512x512:d=1.5:r=12', '-vf', filtro, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1']);
    await ctx.enviar({ sticker: await ctx.servicios.media.sticker(mp4, packDe(ctx), ctx.nombre || 'Asuna') });
}

/** Imagen sobre la que trabajar: la foto del mensaje/respondida o la foto de perfil de quien mencionen. */
async function imagenObjetivo(ctx: Contexto): Promise<Buffer | null> {
    const m = await ctx.medio().catch(() => null);
    if (m && (m.tipo === 'imagen' || m.tipo === 'sticker')) return m.datos;
    const quien = ctx.menciones[0] ?? (m ? null : ctx.citado?.remitente) ?? null;
    const url = quien ? await ctx.fotoPerfil(quien) : null;
    if (!url) return null;
    return traer(url, ctx.senal, 5 * 1024 * 1024).catch(() => null);
}

const EFECTOS: Record<string, { vf: string; animado?: boolean }> = {
    blur: { vf: 'scale=512:-2,boxblur=12:2' },
    gris: { vf: 'scale=720:-2,format=gray' },
    pixelar: { vf: 'scale=512:-2,scale=iw/16:-2,scale=iw*16:-2:flags=neighbor' },
    carcel: { vf: 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,drawgrid=w=64:h=600:t=14:c=0x222222@0.95' },
    rip: { vf: `scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=gray,drawbox=y=400:h=112:w=iw:color=black@0.7:t=fill,drawtext=fontfile=${FUENTE}:text='R.I.P.':fontsize=72:fontcolor=white:x=(w-text_w)/2:y=420` },
    wasted: { vf: `scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=gray,format=yuv420p,drawbox=y=210:h=96:w=iw:color=black@0.6:t=fill,drawtext=fontfile=${FUENTE}:text='WASTED':fontsize=80:fontcolor=0xD32F2F:borderw=3:bordercolor=black:x=(w-text_w)/2:y=218` },
    trigger: { animado: true, vf: `scale=560:560:force_original_aspect_ratio=increase,crop=560:560,crop=512:512:24+20*sin(n*2.1):24+20*cos(n*2.7),colorchannelmixer=rr=1:gg=0.6:bb=0.6,drawbox=y=432:h=80:w=iw:color=0xD32F2F:t=fill,drawtext=fontfile=${FUENTE}:text='TRIGGERED':fontsize=56:fontcolor=white:x=(w-text_w)/2:y=446,format=yuv420p` },
    petpet: { animado: true, vf: "scale=400:400:force_original_aspect_ratio=increase,crop=400:400,scale=w=400:h='400-90*abs(sin(t*9))':eval=frame,pad=512:512:(ow-iw)/2:oh-ih:color=white,format=yuv420p" },
};

async function efecto(ctx: Contexto, nombre: string): Promise<void> {
    const img = await imagenObjetivo(ctx);
    if (!img) return ctx.responder(`🖼️ Responde una foto con *${P(ctx)}${nombre}* o menciona a alguien (uso su foto de perfil).`);
    const e = EFECTOS[nombre]!;
    await ctx.reaccionar('⏳');
    try {
        if (e.animado) {
            const mp4 = await ctx.servicios.media.transformar(nombre, img, ['-loop', '1', '-t', '1.5', '-r', '15', '-i', 'pipe:0', '-vf', e.vf, '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'], 60_000);
            await ctx.enviar({ video: mp4, gifPlayback: true, mimetype: 'video/mp4' });
        } else {
            const jpg = await ctx.servicios.media.transformar(nombre, img, ['-i', 'pipe:0', '-vf', e.vf, '-frames:v', '1', '-f', 'mjpeg', '-q:v', '3', 'pipe:1']);
            await ctx.enviar({ image: jpg });
        }
    } catch { await ctx.reaccionar('❌'); await ctx.responder('😵 No pude aplicar el efecto a esa imagen.'); }
}

/** ¿El WebP es animado? (lleva el bloque ANIM). */
const webpAnimado = (b: Buffer) => b.subarray(0, 64).includes('VP8X') && b.indexOf('ANIM') > 0 && b.indexOf('ANIM') < 200;

// ── #pdf: JPEG → PDF escrito a mano (sin dependencias) ───────
/** Ancho y alto de un JPEG leyendo su cabecera SOF. */
export function medidasJpeg(b: Buffer): [number, number] | null {
    let i = 2;
    while (i < b.length - 9) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1]!;
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
        i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
}

export function crearPdf(jpegs: Buffer[]): Buffer {
    const partes: Buffer[] = [];
    const offsets: number[] = [];
    let total = 0;
    const poner = (b: Buffer | string) => { const buf = typeof b === 'string' ? Buffer.from(b, 'latin1') : b; partes.push(buf); total += buf.length; };
    const objeto = (n: number, cuerpo: (Buffer | string)[]) => { offsets[n] = total; poner(`${n} 0 obj\n`); cuerpo.forEach(poner); poner('\nendobj\n'); };
    poner('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const n = jpegs.length;
    // 1 catálogo, 2 páginas, luego por imagen: página, contenido, imagen
    objeto(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    objeto(2, [`<< /Type /Pages /Count ${n} /Kids [${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`]);
    jpegs.forEach((j, i) => {
        const [w, h] = medidasJpeg(j) ?? [595, 842];
        const base = 3 + i * 3;
        const dibujo = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
        objeto(base, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${base + 2} 0 R >> >> /Contents ${base + 1} 0 R >>`]);
        objeto(base + 1, [`<< /Length ${dibujo.length} >>\nstream\n${dibujo}\nendstream`]);
        objeto(base + 2, [`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.length} >>\nstream\n`, j, '\nendstream']);
    });
    const xref = total;
    const nObj = 3 + n * 3;
    poner(`xref\n0 ${nObj}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
    poner(`trailer\n<< /Size ${nObj} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return Buffer.concat(partes);
}

const pdfs = new Partidas<Buffer[]>(500);
const MAX_PDF = 20;

async function pdf(ctx: Contexto): Promise<void> {
    const k = ctx.chat + '|' + ctx.remitente;
    const arg = ctx.args[0]?.toLowerCase();
    if (arg === 'listo') {
        const fotos = pdfs.get(k);
        if (!fotos?.length) return ctx.responder(`📄 Primero manda fotos con *${P(ctx)}pdf*.`);
        pdfs.delete(k);
        return ctx.enviar({ document: crearPdf(fotos), mimetype: 'application/pdf', fileName: `asuna-${Date.now()}.pdf`, caption: `📄 ${fotos.length} página(s)` });
    }
    if (arg === 'cancelar') { pdfs.delete(k); return ctx.responder('🗑️ PDF cancelado.'); }
    const m = await ctx.medio();
    if (m?.tipo !== 'imagen') return ctx.responder(`📄 Manda (o responde) fotos con *${P(ctx)}pdf*, y al final *${P(ctx)}pdf listo*.`);
    const fotos = pdfs.get(k) ?? [];
    if (fotos.length >= MAX_PDF) return ctx.responder(`📦 Máximo ${MAX_PDF} fotos. Escribe *${P(ctx)}pdf listo*.`);
    const jpg = await ctx.servicios.media.transformar('pdfjpg', m.datos, ['-i', 'pipe:0', '-vf', "scale='min(1600,iw)':-2,format=yuvj420p", '-frames:v', '1', '-f', 'mjpeg', '-q:v', '4', 'pipe:1']);
    fotos.push(jpg);
    pdfs.set(k, fotos, 30 * 60_000);
    await ctx.responder(`📄 Foto ${fotos.length} guardada. Manda más o escribe *${P(ctx)}pdf listo*.`);
}

// ── #sr: responder con un sticker guardado ───────────────────
interface Guardados { [nombre: string]: string }
async function sr(ctx: Contexto): Promise<void> {
    const [a0 = '', a1] = ctx.args;
    const mios = ctx.db.dato<Guardados>('sr', ctx.remitente, {});
    const nombres = Object.keys(mios);
    if (a0.toLowerCase() === 'guardar') {
        const m = await ctx.medio();
        if (m?.tipo !== 'sticker') return ctx.responder(`💾 Responde un sticker con *${P(ctx)}sr guardar [nombre]*`);
        if (m.datos.length > 400 * 1024) return ctx.responder('📦 Ese sticker pesa mucho.');
        if (nombres.length >= 20 && !mios[a1 ?? '']) return ctx.responder('📦 Máximo 20 stickers guardados.');
        const nombre = (a1 ?? String(nombres.length + 1)).toLowerCase().slice(0, 20);
        ctx.db.cambiarDato<Guardados, void>('sr', ctx.remitente, {}, (g) => { g[nombre] = m.datos.toString('base64'); });
        return ctx.responder(`💾 Guardado como *${nombre}*. Úsalo con *${P(ctx)}sr ${nombre}*.`);
    }
    if (a0.toLowerCase() === 'lista') return ctx.responder(nombres.length ? `💾 *Tus stickers*\n${nombres.map((n, i) => `${i + 1}. ${n}`).join('\n')}` : `💾 No tienes stickers guardados. *${P(ctx)}sr guardar [nombre]*`);
    if (a0.toLowerCase() === 'borrar') {
        ctx.db.cambiarDato<Guardados, void>('sr', ctx.remitente, {}, (g) => { delete g[(a1 ?? '').toLowerCase()]; });
        return ctx.responder('🗑️ Listo.');
    }
    if (!nombres.length) return ctx.responder(`💾 Primero guarda uno: responde un sticker con *${P(ctx)}sr guardar risa*`);
    const pedido = /^sr(\d)$/.exec(ctx.comando)?.[1] ?? (a0.replace(/^sr/i, '') || '');
    const nombre = /^\d+$/.test(pedido) ? nombres[Number(pedido) - 1] : pedido ? pedido.toLowerCase() : nombres[Math.floor(Math.random() * nombres.length)];
    const b64 = nombre ? mios[nombre] : undefined;
    if (!b64) return ctx.responder(`🔎 No tienes un sticker *${pedido}*. Mira *${P(ctx)}sr lista*.`);
    await ctx.enviar({ sticker: Buffer.from(b64, 'base64') });
}

export async function ejecutar(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    const arg = ctx.args.join(' ').trim();
    try {
        switch (c) {
            case 'ttp': return arg ? stickerDeTexto(ctx, arg, 'color') : ctx.responder(`🔤 Ej: *${P(ctx)}ttp hola*`);
            case 'attp': return arg ? attp(ctx, arg) : ctx.responder(`🌈 Ej: *${P(ctx)}attp hola*`);
            case 'brat': return arg ? stickerDeTexto(ctx, arg, 'brat') : ctx.responder(`💚 Ej: *${P(ctx)}brat soy así*`);
            case 'qc': {
                const texto = (arg || ctx.citado?.texto || '').slice(0, 200);
                if (!texto) return ctx.responder(`💬 Responde un mensaje con *${P(ctx)}qc*`);
                const quien = ctx.citado && !arg ? ctx.citado.remitente : ctx.remitente;
                const nombre = (quien === ctx.remitente ? ctx.nombre : '') || arroba(quien);
                const lineas = partir(texto, 26, 7);
                const alto = 110 + lineas.length * 40;
                const filtro = `format=rgba,drawbox=x=16:y=(ih-${alto})/2:w=480:h=${alto}:color=0x1F2C34:t=fill,`
                    + lineasCentradas([nombre.slice(0, 24)], { tam: 30, color: '0x53BDEB', y0: Math.round((512 - alto) / 2) + 22, x: '40' }) + ','
                    + lineasCentradas(lineas, { tam: 30, color: 'white', y0: Math.round((512 - alto) / 2) + 72, x: '40', fuente: FUENTE_NORMAL });
                const imagen = await png(ctx, 'qc' + nombre + texto, 'black@0.0', filtro);
                return ctx.enviar({ sticker: await ctx.servicios.media.sticker(imagen, packDe(ctx), ctx.nombre || 'Asuna') });
            }
            case 'drake': {
                const [no = '', si = ''] = arg.split('|').map((s) => s.trim());
                if (!no || !si) return ctx.responder(`🙅👉 Ej: *${P(ctx)}drake estudiar | dormir*`);
                const filtro = 'drawbox=x=0:y=0:w=256:h=256:color=0xF4511E:t=fill,drawbox=x=0:y=256:w=256:h=256:color=0x43A047:t=fill,'
                    + lineasCentradas(['NO'], { tam: 64, color: 'white', y0: 95, x: '(256-text_w)/2' }) + ','
                    + lineasCentradas(['SÍ'], { tam: 64, color: 'white', y0: 350, x: '(256-text_w)/2' }) + ','
                    + lineasCentradas(partir(no, 12, 5), { tam: 30, color: 'black', y0: 60, x: '256+(256-text_w)/2', fuente: FUENTE_NORMAL }) + ','
                    + lineasCentradas(partir(si, 12, 5), { tam: 30, color: 'black', y0: 316, x: '256+(256-text_w)/2', fuente: FUENTE_NORMAL });
                return ctx.enviar({ image: await png(ctx, 'drake' + arg, 'white', filtro) });
            }
            case 'tweet': {
                if (!arg) return ctx.responder(`🐦 Ej: *${P(ctx)}tweet hoy no madrugo*`);
                const lineas = partir(arg.slice(0, 280), 38, 7);
                const filtro = lineasCentradas([(ctx.nombre || 'Usuario').slice(0, 30)], { tam: 34, color: 'black', y0: 40, x: '40' }) + ','
                    + lineasCentradas([`@${ctx.numero.slice(-6)}`], { tam: 26, color: '0x536471', y0: 84, x: '40', fuente: FUENTE_NORMAL }) + ','
                    + lineasCentradas(lineas, { tam: 32, color: '0x0F1419', y0: 140, x: '40', fuente: FUENTE_NORMAL }) + ','
                    + lineasCentradas([new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 16).replace('T', ' · ')], { tam: 22, color: '0x536471', y0: 150 + lineas.length * 39 + 20, x: '40', fuente: FUENTE_NORMAL });
                return ctx.enviar({ image: await png(ctx, 'tw' + ctx.nombre + arg, 'white', filtro, '800x' + (2 * Math.ceil((260 + lineas.length * 39) / 2))) });
            }
            case 'blur': case 'gris': case 'pixelar': case 'carcel': case 'cárcel': case 'rip': case 'wasted': case 'trigger': case 'petpet':
                return efecto(ctx, c === 'cárcel' ? 'carcel' : c);
            case 'hd': {
                const m = await ctx.medio();
                if (m?.tipo !== 'imagen') return ctx.responder(`🔍 Responde una foto con *${P(ctx)}hd*`);
                await ctx.reaccionar('⏳');
                const jpg = await ctx.servicios.media.transformar('hd', m.datos, ['-i', 'pipe:0', '-vf', "scale='min(2048,iw*2)':-2:flags=lanczos,unsharp=5:5:0.8", '-frames:v', '1', '-f', 'mjpeg', '-q:v', '2', 'pipe:1'], 60_000);
                return ctx.enviar({ image: jpg, caption: '🔍 Más grande y nítida.' });
            }
            case 'togif': {
                const m = await ctx.medio();
                if (m?.tipo !== 'sticker') return ctx.responder(`🎞️ Responde un sticker con *${P(ctx)}togif*`);
                if (webpAnimado(m.datos)) return ctx.responder('🎞️ Aún no puedo convertir stickers *animados* (ffmpeg no los lee). Los quietos sí.');
                return ctx.enviar({ image: await ctx.servicios.media.aImagen(m.datos) });
            }
            case 'wm': {
                const m = await ctx.medio();
                if (m?.tipo !== 'sticker') return ctx.responder(`🏷️ Responde un sticker con *${P(ctx)}wm nombre | autor*`);
                const [pack = packDe(ctx), autor = ctx.nombre || 'Asuna'] = arg.split('|').map((s) => s.trim()).filter(Boolean);
                return ctx.enviar({ sticker: ponerMetadatosSticker(m.datos, pack.slice(0, 40), autor.slice(0, 40)) });
            }
            case 'ss': {
                const m = await ctx.medio();
                if (m?.tipo !== 'video') return ctx.responder(`🔊 Responde un video con *${P(ctx)}ss*`);
                await ctx.reaccionar('⏳');
                const [sticker, sonido] = await Promise.all([
                    ctx.servicios.media.sticker(m.datos, packDe(ctx), ctx.nombre || 'Asuna'),
                    ctx.servicios.media.aSonidoSticker(m.datos).catch(() => null), // video sin sonido: sticker normal
                ]);
                // Sticker con sonido: UN solo mensaje (el sonido va dentro del sticker, como en WhatsApp)
                return ctx.enviar(sonido ? { sticker, sound: sonido } : { sticker });
            }
            case 'sr': case 'sr1': case 'sr2': case 'sr3': case 'sr4': case 'sr5': case 'sr6': case 'sr7': case 'sr8': case 'sr9': return sr(ctx);
            case 'emojimix': {
                const emojis = [...arg.replace(/\s|\+/g, '')].filter((ch) => /\p{Extended_Pictographic}/u.test(ch));
                if (emojis.length < 2) return ctx.responder(`🧪 Ej: *${P(ctx)}emojimix 😂+🔥*`);
                try {
                    const img = await traer(`https://emojik.vercel.app/s/${encodeURIComponent(emojis[0]!)}_${encodeURIComponent(emojis[1]!)}?size=256`, ctx.senal, 1024 * 1024);
                    return ctx.enviar({ sticker: await ctx.servicios.media.sticker(img, packDe(ctx), 'Emoji Kitchen') });
                } catch { return ctx.responder('🧪 Esa mezcla no existe o el servicio no respondió.'); }
            }
            case 'pdf': return pdf(ctx);
        }
    } catch (e) {
        await ctx.reaccionar('❌').catch(() => {});
        const err = e as Error & { codigo?: string };
        await ctx.responder(err.codigo === 'no_instalado' ? '🛠️ Falta ffmpeg en el servidor. Avísale al Owner.' : err.name === 'ColaLlena' ? '🌙 Hay mucho en cola. Intenta en un momento.' : '😵 No pude hacer esa imagen.');
    }
}
