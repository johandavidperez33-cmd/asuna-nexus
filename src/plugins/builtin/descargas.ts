import type { Contexto } from '../runtime.ts';
import { traer } from '../lib/comun.ts';
import { ajuste } from '../../core/ajustes.ts';

const duracion = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const num = (n?: number) => (n === undefined ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} mil` : String(n));
const letras = (t: string) => [...t];
const corto = (t: string, max: number) => (letras(t).length > max ? letras(t).slice(0, max - 1).join('').trimEnd() + '…' : t);

/** Ancho aproximado en pantalla (medido en WhatsApp para Android, en negrita): las mayúsculas ocupan más. */
export function anchoTexto(t: string): number {
    let n = 0;
    for (const c of t) n += c === ' ' ? 8 : /\p{Extended_Pictographic}/u.test(c) && !/\d/.test(c) ? 42 : /\p{Lu}/u.test(c) ? 19 : c > '\u2e7f' ? 30 : 14.5;
    return n;
}
const recortar = (t: string, ancho: number) => {
    if (anchoTexto(t) <= ancho) return t;
    const l = letras(t);
    while (l.length && anchoTexto(l.join('') + '…') > ancho) l.pop();
    return l.join('').trimEnd() + '…';
};

/** Parte un texto en renglones de hasta `ancho`, sin cortar palabras si se puede. */
function renglones(texto: string, ancho: number, max: number): string[] {
    const out: string[] = [];
    let linea = '';
    for (const palabra of texto.split(/\s+/).filter(Boolean).map((p) => recortar(p, ancho))) {
        if (linea && anchoTexto(`${linea} ${palabra}`) > ancho) { out.push(linea); linea = palabra; } else linea = linea ? `${linea} ${palabra}` : palabra;
    }
    if (linea) out.push(linea);
    if (out.length > max) { out[max - 1] = recortar(out.slice(max - 1).join(' '), ancho); out.length = max; }
    return out;
}

/** WhatsApp hace el globo del ancho del renglón más largo MÁS la hora; con esto queda igual al del audio, que es fijo. */
export const ANCHO = 340;

/** Datos de la canción en renglones cortos. Sin link: el video se abre tocando la foto. */
export function fichaMusica(r: { titulo: string; canal?: string; duracionS: number; vistas?: number; likes?: number; fecha?: string }): string {
    const fecha = r.fecha && /^\d{8}$/.test(r.fecha) ? `${r.fecha.slice(6)}/${r.fecha.slice(4, 6)}/${r.fecha.slice(0, 4)}` : '';
    return [
        '╭───── 🌹 ─────╮',
        ...renglones(r.titulo.replace(/[*_~`]/g, ' '), ANCHO, 5).map((l) => `*${l}*`),
        r.canal ? `🎤 ${recortar(r.canal, ANCHO - 50)}` : '',
        [`⏱️ ${duracion(r.duracionS)}`, r.vistas !== undefined ? `👁️ ${num(r.vistas)}` : ''].filter(Boolean).join(' · '),
        r.likes !== undefined ? `❤️ ${num(r.likes)}` : '',
        fecha ? `📅 ${fecha}` : '',
        '╰───── ❀ ─────╯',
    ].filter(Boolean).join('\n');
}

export async function ejecutar(ctx: Contexto): Promise<void> {
    const que = ctx.args.join(' ').trim();
    if (!ajuste<boolean>('descargas.activas')) return ctx.responder('📥 Las descargas están apagadas por ahora.');
    const audio = ctx.comando !== 'video' && ctx.comando !== 'ytmp4';
    if (!que) {
        await ctx.responder(`🎵 Escribe qué buscar. Ej: *${ctx.prefijo}${audio ? 'play' : 'video'} Karol G Provenza*`);
        return;
    }
    await ctx.reaccionar('🔎');
    try {
        const r = await ctx.servicios.media.descargar(que, audio ? 'audio' : 'video', ctx.senal);
        if (audio) {
            let caratula: Buffer | null = null;
            // Se pide la carátula mientras tanto; si tarda o falla, se manda solo el texto.
            if (ajuste<boolean>('descargas.caratula') && r.miniatura && /^https:\/\//.test(r.miniatura)) caratula = await traer(r.miniatura.replace('/vi_webp/', '/vi/').replace(/\.webp(\?.*)?$/, '.jpg').replace(/(maxresdefault|hqdefault|sddefault)/, 'mqdefault'), ctx.senal, 2 * 1024 * 1024).catch(() => null);
            // Dos mensajes seguidos: primero la carátula con los datos y el link, enseguida el audio.
            const ficha = fichaMusica(r);
            // Tarjeta pequeña (miniatura al lado del texto), del mismo ancho que el audio.
            if (caratula) await ctx.enviar({ text: ficha, contextInfo: { externalAdReply: { title: corto(r.titulo, 20), body: corto(r.canal ?? 'YouTube', 20), thumbnail: caratula, mediaType: 1, sourceUrl: r.link, renderLargerThumbnail: false, showAdAttribution: false } } });
            else await ctx.responder(ficha);
            await ctx.enviar({ audio: r.archivo, mimetype: r.mimetype });
        } else {
            await ctx.enviar({ video: r.archivo, mimetype: r.mimetype, caption: `🎬 *${r.titulo}*\n⏱️ ${duracion(r.duracionS)}` });
        }
        await ctx.reaccionar('✅');
    } catch (e) {
        const err = e as Error & { codigo?: string };
        // Queda en el registro del servidor (journalctl) para saber la causa real.
        console.warn(JSON.stringify({ level: 40, modulo: 'descargas', comando: ctx.comando, codigo: err.codigo, err: String(err.message).slice(0, 500) }));
        await ctx.reaccionar('❌');
        // También en Incidentes (app y panel web) con el error real de YouTube.
        if (!['tamano', 'formato'].includes(err.codigo ?? '') && err.name !== 'ColaLlena') {
            try { ctx.db.incidente('aviso', 'descarga', `${ctx.comando}: ${String(err.message).slice(0, 300)}`); } catch { /* sin registro */ }
        }
        const pideCookies = /sign in|not a bot|cookies|confirm/i.test(String(err.message));
        const texto = err.codigo === 'tamano' ? `📦 ${err.message}.`
            : err.codigo === 'formato' ? `🔎 ${err.message}.`
            : err.codigo === 'no_instalado' ? '🛠️ Falta yt-dlp en el servidor. Avísale al Owner.'
            : err.name === 'ColaLlena' ? '🌙 Hay muchas descargas en cola. Intenta en un momento.'
            : pideCookies ? '🍪 YouTube pide verificación. El Owner debe poner las cookies en la app (Ajustes → Descargas).'
            : '😵 YouTube no respondió. Intenta otra vez en un rato.';
        await ctx.responder(texto);
    }
}
