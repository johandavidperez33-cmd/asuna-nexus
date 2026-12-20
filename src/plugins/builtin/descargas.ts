import type { Contexto } from '../runtime.ts';
import { traer } from '../lib/comun.ts';
import { ajuste } from '../../core/ajustes.ts';

const duracion = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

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
            const ficha = `╭─── 🌹 *ASUNA MUSIC* 🌹 ───╮\n│ 🎶 *${r.titulo}*\n${r.canal ? `│ 🎤 ${r.canal}\n` : ''}│ ⏱️ ${duracion(r.duracionS)}\n╰────────── ❀ ──────────╯`;
            let caratula: Buffer | null = null;
            if (ajuste<boolean>('descargas.caratula') && r.miniatura && /^https:\/\//.test(r.miniatura)) caratula = await traer(r.miniatura.replace('/vi_webp/', '/vi/').replace(/\.webp(\?.*)?$/, '.jpg'), ctx.senal, 2 * 1024 * 1024).catch(() => null);
            if (caratula) await ctx.enviar({ image: caratula, caption: ficha });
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
        const texto = err.codigo === 'tamano' ? `📦 ${err.message}.`
            : err.codigo === 'formato' ? `🔎 ${err.message}.`
            : err.codigo === 'no_instalado' ? '🛠️ Falta yt-dlp en el servidor. Avísale al Owner.'
            : err.name === 'ColaLlena' ? '🌙 Hay muchas descargas en cola. Intenta en un momento.'
            : '😵 YouTube no respondió. Intenta otra vez en un rato.';
        await ctx.responder(texto);
    }
}
