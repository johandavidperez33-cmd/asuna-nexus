import type { Contexto } from '../runtime.ts';
import { stickerDeTexto } from './imagenes.ts';

function explicar(e: unknown): string {
    const err = e as Error & { codigo?: string };
    if (err.codigo === 'tamano') return `📦 ${err.message}.`;
    if (err.codigo === 'formato') return `🖼️ ${err.message}.`;
    if (err.codigo === 'tiempo') return '⌛ Tardó demasiado. Prueba con un archivo más corto.';
    if (err.name === 'ColaLlena') return '🌙 Hay muchos archivos en cola. Intenta en un momento.';
    if (err.codigo === 'no_instalado') return '🛠️ Falta ffmpeg en el servidor. Avísale al Owner.';
    return '😵 No pude convertir ese archivo.';
}

export async function ejecutar(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    const medio = await ctx.medio();
    if (c === 's' || c === 'sticker' || c === 'stiker') {
        if (!medio && ctx.args.length) {
            try { await stickerDeTexto(ctx, ctx.args.join(' '), 'blanco'); } catch (e) { await ctx.responder(explicar(e)); }
            return;
        }
        if (!medio || (medio.tipo !== 'imagen' && medio.tipo !== 'video' && medio.tipo !== 'sticker')) {
            await ctx.responder(`🖼️ Manda una foto, GIF o video corto con *${ctx.prefijo}s*, responde a uno, o escribe *${ctx.prefijo}s hola* para un sticker de texto.`);
            return;
        }
        await ctx.reaccionar('⏳');
        try {
            const pack = ctx.args.join(' ').trim() || ctx.db.dato<string>('packNombre', ctx.remitente, '') || 'Asuna Nexus';
            const sticker = await ctx.servicios.media.sticker(medio.datos, pack.slice(0, 40), ctx.nombre || 'Asuna');
            await ctx.enviar({ sticker });
            await ctx.reaccionar('✅');
        } catch (e) {
            await ctx.reaccionar('❌');
            await ctx.responder(explicar(e));
        }
        return;
    }
    if (c === 'toimg' || c === 'img') {
        if (medio?.tipo !== 'sticker') { await ctx.responder(`🔁 Responde a un sticker con *${ctx.prefijo}toimg*.`); return; }
        try {
            await ctx.enviar({ image: await ctx.servicios.media.aImagen(medio.datos), caption: '🖼️ Aquí está tu imagen.' });
        } catch (e) { await ctx.responder(explicar(e)); }
        return;
    }
    // mp3
    if (medio?.tipo !== 'video' && medio?.tipo !== 'audio') { await ctx.responder(`🎵 Responde a un video con *${ctx.prefijo}mp3*.`); return; }
    await ctx.reaccionar('⏳');
    try {
        await ctx.enviar({ audio: await ctx.servicios.media.aMp3(medio.datos), mimetype: 'audio/mpeg' });
        await ctx.reaccionar('✅');
    } catch (e) {
        await ctx.reaccionar('❌');
        await ctx.responder(explicar(e));
    }
}
