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
            const num = (n?: number) => (n === undefined ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} mil` : String(n));
            const fecha = r.fecha && /^\d{8}$/.test(r.fecha) ? `${r.fecha.slice(6)}/${r.fecha.slice(4, 6)}/${r.fecha.slice(0, 4)}` : '';
            const datos = [`⏱️ ${duracion(r.duracionS)}`, r.vistas !== undefined ? `👁️ ${num(r.vistas)}` : '', r.likes !== undefined ? `❤️ ${num(r.likes)}` : '', fecha ? `📅 ${fecha}` : ''].filter(Boolean).join(' · ');
            let caratula: Buffer | null = null;
            if (ajuste<boolean>('descargas.caratula') && r.miniatura && /^https:\/\//.test(r.miniatura)) caratula = await traer(r.miniatura.replace('/vi_webp/', '/vi/').replace(/\.webp(\?.*)?$/, '.jpg'), ctx.senal, 2 * 1024 * 1024).catch(() => null);
            // La carátula va pegada al audio (tarjeta con foto, título, datos y link de YouTube).
            await ctx.enviar({
                audio: r.archivo, mimetype: r.mimetype,
                contextInfo: { externalAdReply: {
                    title: `🌹 ${r.titulo}`.slice(0, 100),
                    body: `${r.canal ? '🎤 ' + r.canal + '\n' : ''}${datos}${r.link ? '\n🔗 ' + r.link : ''}`.slice(0, 250),
                    mediaType: 1, renderLargerThumbnail: true, showAdAttribution: false,
                    ...(caratula ? { thumbnail: caratula } : {}),
                    ...(r.link ? { sourceUrl: r.link, mediaUrl: r.link } : {}),
                } },
            });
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
