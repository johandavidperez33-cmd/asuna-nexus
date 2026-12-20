// Waifus, nekos, husbandos y kitsunes: aparece una en el chat, el primero en #reclamar se la queda.
// Imágenes de purrbot.site (husbandos: sin imagen, no hay fuente libre). Se guarda la URL, no la imagen.

import type { Contexto } from '../runtime.ts';
import { ajuste } from '../../core/ajustes.ts';
import { dinero, azar, elegir, arroba, tiempo, MIN, leerU, cambiarU, pagar, objetivo, anotar, esperar, Partidas, traerJson, traer, type Item } from '../lib/comun.ts';

const NOMBRES_F = ['Sakura', 'Yuki', 'Hana', 'Aiko', 'Mei', 'Rin', 'Kaori', 'Nana', 'Emi', 'Miku', 'Akari', 'Hikari', 'Ayame', 'Kaede', 'Sora', 'Yume', 'Mio', 'Haruka', 'Natsuki', 'Rei', 'Shiori', 'Chika', 'Momo', 'Nozomi', 'Asuka', 'Kurumi', 'Mizuki', 'Tsubaki', 'Hotaru', 'Airi'];
const NOMBRES_M = ['Haruto', 'Ren', 'Sora', 'Kaito', 'Yuto', 'Riku', 'Takumi', 'Daiki', 'Akira', 'Hiro', 'Kenji', 'Shin', 'Ryo', 'Itsuki', 'Kazuto', 'Souta', 'Hayato', 'Kei', 'Rei', 'Tsubasa'];
const RAREZAS = [
    { n: 'Común', e: '⚪', min: 1_000, max: 4_000, p: 0.6 },
    { n: 'Rara', e: '🔵', min: 5_000, max: 12_000, p: 0.27 },
    { n: 'Épica', e: '🟣', min: 15_000, max: 35_000, p: 0.1 },
    { n: 'Legendaria', e: '🟡', min: 50_000, max: 120_000, p: 0.03 },
];
const TIPOS: Record<string, { cats: string[]; titulo: string; nombres: string[]; emoji: string }> = {
    waifu: { cats: ['holo', 'senko', 'shiro', 'okami'], titulo: 'Waifu', nombres: NOMBRES_F, emoji: '🌸' },
    neko: { cats: ['neko'], titulo: 'Neko', nombres: NOMBRES_F, emoji: '🐱' },
    kitsune: { cats: ['kitsune'], titulo: 'Kitsune', nombres: NOMBRES_F, emoji: '🦊' },
    husbando: { cats: [], titulo: 'Husbando', nombres: NOMBRES_M, emoji: '💙' },
};

const apariciones = new Partidas<Item>(2_000);

export async function ejecutar(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    if (TIPOS[c]) return aparecer(ctx, c);
    const fn = ({ reclamar: reclamar, claim: reclamar, harem: harem, verwaifu: verwaifu, vwaifu: vender, regalarwaifu: regalar, topwaifus: topwaifus } as Record<string, (c: Contexto) => Promise<void>>)[c];
    if (fn) await fn(ctx);
}

function rareza(): typeof RAREZAS[number] {
    let r = Math.random();
    for (const x of RAREZAS) { if (r < x.p) return x; r -= x.p; }
    return RAREZAS[0]!;
}

async function aparecer(ctx: Contexto, tipo: string): Promise<void> {
    const falta = esperar(ctx, 'waifu', 3 * MIN);
    if (falta) return ctx.responder(`⏳ Espera *${tiempo(falta)}* para invocar otra.`);
    const t = TIPOS[tipo]!;
    const rz = rareza();
    const item: Item = { n: `${elegir(t.nombres)} (${t.titulo})`, v: azar(rz.min, rz.max), r: rz.n, e: rz.e, img: '' };
    if (t.cats.length) {
        try { item.img = (await traerJson<{ link?: string }>(`https://api.purrbot.site/v2/img/sfw/${elegir(t.cats)}/img`, ctx.senal)).link ?? ''; } catch { /* sin imagen */ }
    }
    apariciones.set(ctx.chat, item, 2 * MIN);
    const texto = `${t.emoji} *¡Apareció ${item.n}!*\n${rz.e} ${rz.n} · Valor *${dinero(item.v)}*\n\nEscribe *#reclamar* en 2 minutos para quedártela.`;
    await enviarConImagen(ctx, item.img as string, texto);
}

async function enviarConImagen(ctx: Contexto, url: string, texto: string, menciones: string[] = []): Promise<void> {
    if (url) {
        try {
            const img = await traer(url, ctx.senal, 5 * 1024 * 1024);
            // Con GIF encendidos: aparece animada (halo, rebote y destellos). Si falla, la imagen fija.
            if (ajuste<boolean>('gif.activos')) {
                try { return await ctx.enviar({ video: await ctx.servicios.media.revelar(img), gifPlayback: true, caption: texto, mentions: menciones }); } catch { /* imagen fija */ }
            }
            return await ctx.enviar({ image: img, caption: texto, mentions: menciones });
        } catch { /* sigue con texto */ }
    }
    await ctx.responder(texto, menciones);
}

async function reclamar(ctx: Contexto): Promise<void> {
    const it = apariciones.get(ctx.chat);
    if (!it) return ctx.responder('🌸 No hay ninguna para reclamar. Invoca con *#waifu*, *#neko*, *#kitsune* o *#husbando*.');
    const falta = esperar(ctx, 'reclamar', 3 * MIN);
    if (falta) return ctx.responder(`⏳ Puedes reclamar otra en *${tiempo(falta)}*.`);
    apariciones.delete(ctx.chat);
    const n = cambiarU(ctx.db, ctx.remitente, (u) => { u.waifus.push(it); return u.waifus.length; });
    anotar(ctx, 'waifu');
    await ctx.responder(`💖 ${arroba(ctx.remitente)} se quedó con *${it.n}* ${it.e}. Ya tiene *${n}* en su harem.`, [ctx.remitente]);
}

async function harem(ctx: Contexto): Promise<void> {
    const quien = objetivo(ctx) ?? ctx.remitente;
    const u = leerU(ctx.db, quien);
    if (!u.waifus.length) return ctx.responder(`🌸 ${quien === ctx.remitente ? 'Tu harem está vacío' : arroba(quien) + ' no tiene waifus'}.`, [quien]);
    const pag = Math.max(1, Number(ctx.args.find((a) => /^\d+$/.test(a))) || 1);
    const desde = (pag - 1) * 25;
    const total = u.waifus.reduce((s, w) => s + w.v, 0);
    const lista = u.waifus.slice(desde, desde + 25).map((w, i) => `${desde + i + 1}. ${w.e ?? ''} *${w.n}* — ${dinero(w.v)}`);
    await ctx.responder(`💞 *Harem de ${arroba(quien)}* (${u.waifus.length}) · valor ${dinero(total)}\n\n${lista.join('\n')}`
        + (u.waifus.length > desde + 25 ? `\n\nMás: *#harem ${pag + 1}*` : '') + '\n\n*#verwaifu N* · *#vwaifu N* · *#regalarwaifu @ N*', [quien]);
}

async function verwaifu(ctx: Contexto): Promise<void> {
    const w = leerU(ctx.db, ctx.remitente).waifus[Number(ctx.args[0]) - 1];
    if (!w) return ctx.responder('🌸 Uso: *#verwaifu [número de tu harem]*');
    await enviarConImagen(ctx, (w.img as string) ?? '', `${w.e ?? ''} *${w.n}*\n${w.r ?? ''} · Valor *${dinero(w.v)}*`);
}

async function vender(ctx: Contexto): Promise<void> {
    const arg = (ctx.args[0] ?? '').toLowerCase();
    const r = cambiarU(ctx.db, ctx.remitente, (u) => {
        if (arg === 'todo') { const v = u.waifus.reduce((s, w) => s + w.v, 0); const n = u.waifus.length; u.waifus = []; return { v, txt: `${n} waifus` }; }
        const i = Number(arg) - 1;
        const w = u.waifus[i];
        if (!w) return null;
        u.waifus.splice(i, 1);
        return { v: w.v, txt: w.n };
    });
    if (!r || !r.v) return ctx.responder('🌸 Uso: *#vwaifu [número]* o *#vwaifu todo*');
    pagar(ctx, r.v);
    await ctx.responder(`💰 Vendiste *${r.txt}* por *${dinero(r.v)}*.`);
}

async function regalar(ctx: Contexto): Promise<void> {
    const v = objetivo(ctx);
    const i = Number(ctx.args.find((a) => /^\d+$/.test(a))) - 1;
    if (!v || v === ctx.remitente || i < 0) return ctx.responder('🎁 Uso: *#regalarwaifu @persona [número]*');
    const w = cambiarU(ctx.db, ctx.remitente, (u) => u.waifus.splice(i, 1)[0]);
    if (!w) return ctx.responder('🌸 No tienes una waifu con ese número.');
    cambiarU(ctx.db, v, (u) => { u.waifus.push(w); });
    await ctx.responder(`🎁 ${arroba(ctx.remitente)} le regaló *${w.n}* a ${arroba(v)} 💝`, [ctx.remitente, v]);
}

async function topwaifus(ctx: Contexto): Promise<void> {
    const miembros = ctx.esGrupo ? await ctx.participantes() : [ctx.remitente];
    const lista = miembros.slice(0, 1_000).map((j) => ({ j, n: leerU(ctx.db, j).waifus.length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 10);
    if (!lista.length) return ctx.responder('🌸 Nadie tiene waifus todavía.');
    await ctx.responder('💞 *Top waifus*\n\n' + lista.map((x, i) => `${i + 1}. ${arroba(x.j)} — *${x.n}*`).join('\n'), lista.map((x) => x.j));
}
