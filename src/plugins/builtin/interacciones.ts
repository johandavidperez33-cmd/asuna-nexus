// Interacciones con GIF: #abrazar @alguien → GIF + texto. Los GIF salen de purrbot.site y se convierten
// a MP4 (WhatsApp los muestra como GIF). Si el GIF falla, igual se manda el texto.
// Los +18 solo funcionan si el grupo tiene el ajuste "18" encendido (#18on, del menú de admins).

import type { Contexto } from '../runtime.ts';
import { ajuste } from '../../core/ajustes.ts';
import { arroba, anotar, traer, traerJson } from '../lib/comun.ts';
import { SFW, NSFW, type Fila } from '../lib/gifs.ts';

const TABLA = new Map<string, { f: Fila; nsfw: boolean }>([...SFW.map((f) => [f[0], { f, nsfw: false }] as const), ...NSFW.map((f) => [f[0], { f, nsfw: true }] as const)]);

/** Categoría más fiel en nekos.best (tiene más acciones que purrbot). */
const NEKOS: Record<string, string> = {
    abrazar: 'hug', besar: 'kiss', golpear: 'slap', acariciar: 'pat', morder: 'bite', acurrucar: 'cuddle', patear: 'kick', golpe: 'punch',
    chocar5: 'highfive', tomarmano: 'handhold', cosquillas: 'tickle', alimentar: 'feed', sonrojarse: 'blush', llorar: 'cry', reir: 'laugh',
    bailar: 'dance', saludar: 'wave', enojarse: 'angry', dormir: 'sleep', aplaudir: 'thumbsup', asustar: 'stare', feliz: 'happy', pucheros: 'pout',
    pensar: 'think', sonreir: 'smile', guiñar: 'wink', correr: 'run', facepalm: 'facepalm', aburrido: 'bored', matar: 'shoot', comer: 'nom',
    cocinar: 'feed', cafe: 'sip', borracho: 'sip', bleh: 'bleh', llamar: 'wave', mimar: 'pat', consolar: 'hug', enamorado: 'blowkiss', zape: 'baka',
    trolear: 'teehee', miedo: 'shocked', nervioso: 'confused', sorpresa: 'shocked', brindis: 'sip', celebrar: 'dance', flex: 'smug', perdon: 'nod',
    vampiro: 'bite', drama: 'cry', frio: 'shrug', chisme: 'lurk', selfie: 'salute', estudiar: 'think', dibujar: 'think', pastelazo: 'slap',
    kamehameha: 'punch', bañarse: 'yawn',
};
const WAIFU = new Set(['hug', 'kiss', 'slap', 'pat', 'bite', 'cuddle', 'kick', 'highfive', 'handhold', 'poke', 'wave', 'dance', 'cry', 'smile', 'blush', 'happy', 'wink', 'bonk', 'lick', 'nom', 'kill', 'smug', 'cringe']);

function fuentesGif(comando: string, cat: string, nsfw: boolean, senal: AbortSignal): (() => Promise<string | undefined>)[] {
    const purr = async () => (await traerJson<{ link?: string }>(`https://api.purrbot.site/v2/img/${nsfw ? 'nsfw' : 'sfw'}/${cat}/gif`, senal)).link;
    if (nsfw) return [purr];
    const n = NEKOS[comando];
    const lista: (() => Promise<string | undefined>)[] = [];
    if (n) lista.push(async () => (await traerJson<{ results?: { url?: string }[] }>(`https://nekos.best/api/v2/${n}`, senal)).results?.[0]?.url);
    lista.push(purr);
    const w = n && WAIFU.has(n) ? n : WAIFU.has(cat) ? cat : null;
    if (w) lista.push(async () => (await traerJson<{ url?: string }>(`https://api.waifu.pics/sfw/${w}`, senal)).url);
    return lista;
}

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
        if (!ajuste<boolean>('gif.activos') && !propio) throw new Error('gif apagado');
        let mp4: Buffer | null = null;
        const fuentes = propio ? [async () => propio] : fuentesGif(ctx.comando, cat, e.nsfw, ctx.senal);
        for (const f of fuentes) {
            try {
                const url = await f();
                if (!url) continue;
                mp4 = await ctx.servicios.media.gifAMp4(await traer(url, ctx.senal, 6 * 1024 * 1024));
                break;
            } catch (err) {
                console.warn(JSON.stringify({ level: 40, modulo: 'gif', comando: ctx.comando, err: String((err as Error).message).slice(0, 200) }));
            }
        }
        if (!mp4) throw new Error('sin gif');
        await ctx.enviar({ video: mp4, gifPlayback: true, caption: texto, mentions: menciones });
    } catch {
        await ctx.responder(texto, menciones);
    }
}
