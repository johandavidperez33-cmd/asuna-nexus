// Interacciones con GIF: #abrazar @alguien → GIF + texto. Los GIF salen de purrbot.site y se convierten
// a MP4 (WhatsApp los muestra como GIF). Si el GIF falla, igual se manda el texto.
// Los +18 solo funcionan si el grupo tiene el ajuste "18" encendido (#18on, del menú de admins).

import type { Contexto } from '../runtime.ts';
import { arroba, anotar, traer, traerJson } from '../lib/comun.ts';
import { SFW, NSFW, type Fila } from '../lib/gifs.ts';

const TABLA = new Map<string, { f: Fila; nsfw: boolean }>([...SFW.map((f) => [f[0], { f, nsfw: false }] as const), ...NSFW.map((f) => [f[0], { f, nsfw: true }] as const)]);

export async function ejecutar(ctx: Contexto): Promise<void> {
    const e = TABLA.get(ctx.comando);
    if (!e) return;
    if (e.nsfw) {
        if (!ctx.esGrupo) return ctx.responder('🔞 Los comandos +18 solo funcionan en grupos con *#18on*.');
        if (!ctx.db.grupo(ctx.chat)?.ajustes['18']) return ctx.responder('🔞 Este grupo tiene los +18 apagados. Un admin los activa con *#18on*.');
    }
    const [, cat, conOtro, solo] = e.f;
    const b = ctx.menciones[0] ?? (ctx.citado?.remitente || null);
    const texto = (b && b !== ctx.remitente ? conOtro : solo).replace('{a}', arroba(ctx.remitente)).replace('{b}', b ? arroba(b) : '');
    const menciones = [ctx.remitente, ...(b ? [b] : [])];
    anotar(ctx, 'gif');
    try {
        // Un GIF guardado por los admins para esta acción (#18gif) tiene prioridad.
        const propio = ctx.esGrupo ? (ctx.db.grupo(ctx.chat)?.ajustes['gif:' + ctx.comando] as string | undefined) : undefined;
        const url = propio ?? (await traerJson<{ link?: string; error?: boolean }>(`https://api.purrbot.site/v2/img/${e.nsfw ? 'nsfw' : 'sfw'}/${cat}/gif`, ctx.senal)).link;
        if (!url) throw new Error('sin gif');
        const mp4 = await ctx.servicios.media.gifAMp4(await traer(url, ctx.senal, 6 * 1024 * 1024));
        await ctx.enviar({ video: mp4, gifPlayback: true, caption: texto, mentions: menciones });
    } catch {
        await ctx.responder(texto, menciones);
    }
}
