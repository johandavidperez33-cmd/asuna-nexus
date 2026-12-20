import { ajuste } from '../../core/ajustes.ts';
// Descargas y búsquedas de medios: #dl, #mediafire, #tiktok [tema], #imagen, #youtube, #buscarsticker, #pack.
// Solo para contenido que el usuario tenga derecho a usar. Todo con límites de tamaño y tiempo.
import type { Contexto } from '../runtime.ts';
import { traer, traerJson, barajar } from '../lib/comun.ts';

const P = (ctx: Contexto) => ctx.prefijo;
const MB = 1024 * 1024;
const duracion = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function explicar(e: unknown): string {
    const err = e as Error & { codigo?: string };
    console.warn(JSON.stringify({ level: 40, modulo: 'red', codigo: err.codigo, err: String(err.message).slice(0, 500) }));
    if (err.codigo === 'tamano') return `📦 ${err.message}.`;
    if (err.codigo === 'formato') return `🔎 ${err.message}.`;
    if (err.codigo === 'no_instalado') return '🛠️ Falta yt-dlp en el servidor. Avísale al Owner.';
    if (err.name === 'ColaLlena') return '🌙 Hay muchas descargas en cola. Intenta en un momento.';
    return '😵 No pude descargar eso. Revisa el link o intenta más tarde.';
}

// ── TikTok (tikwm) ───────────────────────────────────────────
interface VideoTikwm { play?: string; title?: string; duration?: number; author?: { nickname?: string } }
const absoluto = (u: string) => (u.startsWith('http') ? u : `https://www.tikwm.com${u}`);

async function tiktokPorLink(ctx: Contexto, url: string): Promise<void> {
    const j = await traerJson<{ code: number; data?: VideoTikwm & { images?: string[] } }>(`https://www.tikwm.com/api/?hd=0&url=${encodeURIComponent(url)}`, ctx.senal);
    if (j.code !== 0 || !j.data) throw new Error('sin video');
    if (j.data.images?.length) {
        for (const img of j.data.images.slice(0, 10)) await ctx.enviar({ image: await traer(img, ctx.senal, 5 * MB) });
        return;
    }
    if (!j.data.play) throw new Error('sin video');
    await ctx.enviar({ video: await traer(absoluto(j.data.play), ctx.senal, 50 * MB), mimetype: 'video/mp4', caption: `🎵 ${(j.data.title ?? '').slice(0, 200)}` });
}

// ── Imágenes (Bing) ──────────────────────────────────────────
export async function buscarImagenes(q: string, senal: AbortSignal): Promise<string[]> {
    const html = (await traer(`https://www.bing.com/images/search?safeSearch=strict&q=${encodeURIComponent(q.slice(0, 100))}`, senal, 4 * MB)).toString('utf8');
    const urls = [...html.matchAll(/murl&quot;:&quot;(https?:\/\/.*?)&quot;/g)].map((m) => m[1]!.replace(/&amp;/g, '&'));
    return [...new Set(urls)].filter((u) => /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u)).slice(0, 30);
}

async function enviarImagenes(ctx: Contexto, q: string, n: number, comoSticker: boolean): Promise<number> {
    const urls = barajar((await buscarImagenes(q, ctx.senal)).slice(0, 15));
    let enviadas = 0;
    for (const u of urls) {
        if (enviadas >= n) break;
        try {
            const img = await traer(u, ctx.senal, 5 * MB);
            if (comoSticker) await ctx.enviar({ sticker: await ctx.servicios.media.sticker(img, ctx.db.dato<string>('packNombre', ctx.remitente, '') || q.slice(0, 30), 'Asuna') });
            else await ctx.enviar({ image: img });
            enviadas++;
        } catch { /* esa imagen falló: se prueba la siguiente */ }
    }
    return enviadas;
}

// ── YouTube en el chat ───────────────────────────────────────
async function youtube(ctx: Contexto, q: string): Promise<void> {
    if (!q) return ctx.responder(`▶️ Ej: *${P(ctx)}youtube lofi para estudiar*`);
    const res = await ctx.servicios.media.buscarYoutube(q, 5, ctx.senal);
    if (!res.length) return ctx.responder('🔎 No encontré videos.');
    await ctx.responder(`▶️ *${q}*\n\n${res.map((r, i) => `*${i + 1}.* ${r.titulo} (${duracion(r.duracionS)})`).join('\n')}\n\nResponde (sin ${P(ctx)}) con el número para el *video*, o *audio 2* para solo el audio.`);
    const quien = ctx.remitente;
    ctx.escuchar('yt|' + quien, 3 * 60_000, async (r) => {
        if (r.remitente !== quien) return false;
        const m = /^(audio|video)?\s*([1-5])$/i.exec(r.texto.trim());
        if (!m) return false;
        const elegido = res[Number(m[2]) - 1]!;
        const audio = m[1]?.toLowerCase() === 'audio';
        ctx.dejarDeEscuchar('yt|' + quien);
        try {
            const d = await ctx.servicios.media.descargar(elegido.url, audio ? 'audio' : 'video', ctx.senal);
            await r.enviar(audio ? { audio: d.archivo, mimetype: d.mimetype } : { video: d.archivo, mimetype: d.mimetype, caption: `🎬 *${d.titulo}*` });
        } catch (e) { await r.responder(explicar(e)); }
        return true;
    });
}

export async function ejecutar(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    if (!['imagen', 'img2', 'foto', 'buscarsticker', 'pack'].includes(c)) {
        if (!ajuste<boolean>('descargas.activas')) return ctx.responder('📥 Las descargas están apagadas por ahora.');
    }
    const arg = ctx.args.join(' ').trim();
    try {
        switch (c) {
            case 'dl': case 'descargar': {
                const url = /https?:\/\/\S+/.exec(arg || ctx.citado?.texto || '')?.[0];
                if (!url) return ctx.responder(`📥 Ej: *${P(ctx)}dl https://vm.tiktok.com/...*\nSirve con TikTok, Instagram, Facebook, X, YouTube y canciones de Spotify.`);
                await ctx.reaccionar('📥');
                if (/tiktok\.com/i.test(url)) await tiktokPorLink(ctx, url);
                else if (/open\.spotify\.com\/track/i.test(url)) {
                    // Spotify no deja bajar audio: se busca la misma canción en YouTube por su título.
                    const o = await traerJson<{ title?: string }>(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, ctx.senal);
                    if (!o.title) return ctx.responder('🔎 No pude leer esa canción de Spotify.');
                    const d = await ctx.servicios.media.descargar(o.title, 'audio', ctx.senal);
                    await ctx.responder(`🎶 *${d.titulo}*\n⏱️ ${duracion(d.duracionS)}`);
                    await ctx.enviar({ audio: d.archivo, mimetype: d.mimetype });
                } else if (/youtu\.?be/i.test(url)) {
                    const d = await ctx.servicios.media.descargar(url, 'video', ctx.senal);
                    await ctx.enviar({ video: d.archivo, mimetype: d.mimetype, caption: `🎬 *${d.titulo}*` });
                } else {
                    const d = await ctx.servicios.media.descargarLink(url, ctx.senal);
                    await ctx.enviar({ video: d.archivo, mimetype: d.mimetype, caption: `📥 ${d.titulo}` });
                }
                return ctx.reaccionar('✅');
            }
            case 'mediafire': {
                const url = /https?:\/\/(www\.)?mediafire\.com\/\S+/i.exec(arg)?.[0];
                if (!url) return ctx.responder(`📁 Ej: *${P(ctx)}mediafire https://www.mediafire.com/file/...*`);
                await ctx.reaccionar('📥');
                const html = (await traer(url, ctx.senal, 3 * MB)).toString('utf8');
                const directo = /href="(https:\/\/download\d*\.mediafire\.com\/[^"]+)"/i.exec(html)?.[1];
                if (!directo) return ctx.responder('🔎 No encontré el archivo (¿link privado o borrado?).');
                const nombre = decodeURIComponent(directo.split('/').pop() ?? 'archivo').slice(0, 120);
                const archivo = await traer(directo, ctx.senal, 60 * MB).catch(() => null);
                if (!archivo) return ctx.responder(`📦 El archivo pasa de 60 MB o no se pudo bajar. Descárgalo aquí:\n${directo}`);
                await ctx.enviar({ document: archivo, mimetype: 'application/octet-stream', fileName: nombre });
                return ctx.reaccionar('✅');
            }
            case 'tiktok': case 'tt': {
                if (!arg) return ctx.responder(`🎵 Ej: *${P(ctx)}tiktok gatos graciosos*`);
                if (/tiktok\.com/i.test(arg)) { await tiktokPorLink(ctx, arg); return; }
                await ctx.reaccionar('🔎');
                const j = await traerJson<{ code: number; data?: { videos?: VideoTikwm[] } }>(`https://www.tikwm.com/api/feed/search?count=10&cursor=0&keywords=${encodeURIComponent(arg.slice(0, 80))}`, ctx.senal);
                const v = barajar((j.data?.videos ?? []).filter((x) => x.play && (x.duration ?? 0) <= 180))[0];
                if (!v) return ctx.responder('🔎 No encontré videos de eso.');
                return ctx.enviar({ video: await traer(absoluto(v.play!), ctx.senal, 50 * MB), mimetype: 'video/mp4', caption: `🎵 ${(v.title ?? '').slice(0, 150)}\n👤 ${v.author?.nickname ?? ''}` });
            }
            case 'imagen': case 'img2': case 'foto': {
                const n = Math.min(5, Math.max(1, Number(ctx.args.at(-1)) || 1));
                const q = (/^\d$/.test(ctx.args.at(-1) ?? '') ? ctx.args.slice(0, -1) : ctx.args).join(' ').trim();
                if (!q) return ctx.responder(`🖼️ Ej: *${P(ctx)}imagen atardecer 3*`);
                await ctx.reaccionar('🔎');
                if (!(await enviarImagenes(ctx, q, n, false))) return ctx.responder('🔎 No encontré imágenes de eso.');
                return;
            }
            case 'buscarsticker': {
                if (!arg) return ctx.responder(`🔎 Ej: *${P(ctx)}buscarsticker gato*`);
                await ctx.reaccionar('🔎');
                if (!(await enviarImagenes(ctx, arg + ' sticker png', 3, true))) return ctx.responder('🔎 No encontré stickers de eso.');
                return;
            }
            case 'pack': {
                if (ctx.args[0]?.toLowerCase() === 'crear') {
                    const nombre = ctx.args.slice(1).join(' ').trim().slice(0, 40);
                    if (!nombre) return ctx.responder(`📦 Ej: *${P(ctx)}pack crear Mis memes*`);
                    ctx.db.guardarDato('packNombre', ctx.remitente, nombre);
                    return ctx.responder(`📦 Listo: tus próximos *${P(ctx)}s* saldrán en el pack *${nombre}*.`);
                }
                if (!arg) return ctx.responder(`📦 Ej: *${P(ctx)}pack gatos* (5 stickers) o *${P(ctx)}pack crear [nombre]*`);
                await ctx.reaccionar('📦');
                const n = await enviarImagenes(ctx, arg + ' sticker png', 5, true);
                if (!n) return ctx.responder('🔎 No encontré stickers de eso.');
                return;
            }
            case 'youtube': case 'yt': return youtube(ctx, arg);
        }
    } catch (e) {
        await ctx.reaccionar('❌').catch(() => {});
        await ctx.responder(explicar(e));
    }
}
