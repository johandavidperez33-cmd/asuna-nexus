// Colección Pokémon: capturar, pokédex, vender, entrenar (y evolucionar), duelos, intercambios, gimnasio y subastas.

import type { Contexto } from '../runtime.ts';
import { dinero, azar, prob, arroba, tiempo, MIN, leerU, cambiarU, pagar, cobrar, objetivo, cantidad, anotar, esperar, Partidas, traer, saldo, type Item, responderConGif } from '../lib/comun.ts';
import { NOMBRES, EVOLUCION, poderBase, esLegendario, imagen, pokemonAlAzar } from '../lib/pokedex.ts';
import { infoPoke, verInfo, animado } from '../lib/pokeinfo.ts';
import { ajuste } from '../../core/ajustes.ts';

export interface Poke extends Item { id: number; nv: number; cp: number; piedra?: boolean; shiny?: boolean }

export function crearPoke(id: number, nv = azar(3, 15)): Poke {
    const cp = Math.round(poderBase(id) * nv * (0.85 + Math.random() * 0.3) * 10);
    return { n: NOMBRES[id]!, id, nv, cp, v: valorDe(id, cp) };
}
const valorDe = (id: number, cp: number) => Math.round(cp * (esLegendario(id) ? 60 : 12));
const verPoke = (p: Poke, i?: number) => `${i !== undefined ? `${i + 1}. ` : ''}${p.shiny ? '✨' : esLegendario(p.id) ? '🌟' : '🔹'} *${p.n}* Nv.${p.nv} · CP ${p.cp} · ${dinero(p.v)}${p.piedra ? ' 🪨' : ''}`;

export async function ejecutar(ctx: Contexto): Promise<void> {
    const fn = ({
        pokemon: capturar, poke: capturar, pokeinfo: pokeinfo, pokedex: pokedex, vender: vender, duelo: duelo, aceptar: aceptar, rechazar: rechazar,
        entrenar: entrenar, intercambiar: intercambiar, gimnasio: gimnasio, atacar: atacar, subasta: subasta, pujar: pujar,
    } as Record<string, (c: Contexto) => Promise<void>>)[ctx.comando];
    if (fn) await fn(ctx);
}

async function conImagen(ctx: Contexto, id: number, texto: string, menciones: string[] = []): Promise<void> {
    try { await ctx.enviar({ image: await traer(imagen(id), ctx.senal, 3 * 1024 * 1024), caption: texto, mentions: menciones }); }
    catch { await ctx.responder(texto, menciones); }
}

async function conAnimacion(ctx: Contexto, id: number, shiny: boolean, texto: string, menciones: string[] = []): Promise<void> {
    if (ajuste<boolean>('gif.activos')) {
        try {
            const mp4 = await ctx.servicios.media.gifAMp4(await traer(animado(id, shiny), ctx.senal, 2 * 1024 * 1024), 360);
            return await ctx.enviar({ video: mp4, gifPlayback: true, caption: texto, mentions: menciones });
        } catch { /* sigue con la imagen fija */ }
    }
    await conImagen(ctx, id, texto, menciones);
}

/** #pokeinfo [nombre o número]: ficha completa con el Pokémon animado. */
async function pokeinfo(ctx: Contexto): Promise<void> {
    const q = ctx.args.join(' ').trim().toLowerCase();
    const n = Number(q);
    const id = Number.isInteger(n) && n >= 1 && n < NOMBRES.length ? n : NOMBRES.findIndex((x, i) => i > 0 && x.toLowerCase() === q);
    if (!q || id < 1) return ctx.responder('📖 Uso: *#pokeinfo Pikachu* o *#pokeinfo 25*');
    const info = await infoPoke(id, ctx.senal);
    const texto = `╭─── 🌹 *#${String(id).padStart(3, '0')} ${NOMBRES[id]}* 🌹 ───╮\n╰────────── ❀ ──────────╯\n${info ? verInfo(info) : '😵 No pude traer la ficha ahora. Intenta en un rato.'}`;
    await conAnimacion(ctx, id, false, texto);
}

async function capturar(ctx: Contexto): Promise<void> {
    const falta = esperar(ctx, 'pokemon', 3 * MIN);
    if (falta) return ctx.responder(`⏳ Tus Pokébolas se recargan en *${tiempo(falta)}*.`);
    const id = pokemonAlAzar();
    if (!esLegendario(id) && prob(0.15)) return ctx.responder(`💨 ¡Un *${NOMBRES[id]}* salvaje escapó de la Pokébola!`);
    const p = crearPoke(id);
    if (prob(1 / 40)) { p.shiny = true; p.v *= 3; }
    const n = cambiarU(ctx.db, ctx.remitente, (u) => { u.pokemon.push(p); return u.pokemon.length; });
    anotar(ctx, 'pokemon');
    // Suspenso: la Pokébola se mueve… y se abre con el Pokémon animado y su ficha completa.
    await ctx.responder(`🔴 ${arroba(ctx.remitente)} lanzó la Pokébola…\n\n⚪ *se mueve…* 1… 2… 3…`, [ctx.remitente]);
    const [info] = await Promise.all([infoPoke(id, ctx.senal), new Promise((r) => setTimeout(r, 1_500))]);
    const cabeza = `${p.shiny ? '✨ *¡SHINY!* ✨ ' : ''}${esLegendario(id) ? '🌟 *¡LEGENDARIO!* ' : ''}💥 *¡Clic!* La Pokébola se abrió\n\n╭─── 🌹 *#${String(id).padStart(3, '0')} ${p.n}* 🌹 ───╮\n│ 📊 Nv.${p.nv} · CP *${p.cp}* · ${dinero(p.v)}\n╰────────── ❀ ──────────╯`;
    const texto = `${cabeza}\n${info ? '\n' + verInfo(info) + '\n' : ''}\n📕 Tienes *${n}* Pokémon.`;
    await conAnimacion(ctx, id, !!p.shiny, texto, [ctx.remitente]);
}

async function pokedex(ctx: Contexto): Promise<void> {
    const quien = objetivo(ctx) ?? ctx.remitente;
    const ps = leerU(ctx.db, quien).pokemon as Poke[];
    if (!ps.length) return ctx.responder(`📕 ${quien === ctx.remitente ? 'No tienes Pokémon. Atrapa con *#pokemon*' : arroba(quien) + ' no tiene Pokémon'}.`, [quien]);
    const pag = Math.max(1, Number(ctx.args.find((a) => /^\d+$/.test(a))) || 1);
    const desde = (pag - 1) * 25;
    const unicos = new Set(ps.map((p) => p.id)).size;
    await ctx.responder(`📕 *Pokédex de ${arroba(quien)}* — ${ps.length} Pokémon (${unicos}/151 distintos)\nValor total: ${dinero(ps.reduce((s, p) => s + p.v, 0))}\n\n`
        + ps.slice(desde, desde + 25).map((p, i) => verPoke(p, desde + i)).join('\n') + (ps.length > desde + 25 ? `\n\nMás: *#pokedex ${pag + 1}*` : ''), [quien]);
}

async function vender(ctx: Contexto): Promise<void> {
    const arg = (ctx.args[0] ?? '').toLowerCase();
    const r = cambiarU(ctx.db, ctx.remitente, (u) => {
        const ps = u.pokemon as Poke[];
        if (arg === 'todo') { const v = ps.reduce((s, p) => s + p.v, 0); const n = ps.length; u.pokemon = []; return { v, n }; }
        if (arg === 'repetidos') {
            const mejor = new Map<number, Poke>();
            for (const p of ps) if (!mejor.has(p.id) || mejor.get(p.id)!.cp < p.cp) mejor.set(p.id, p);
            const quedan = new Set(mejor.values());
            const vendidos = ps.filter((p) => !quedan.has(p));
            u.pokemon = ps.filter((p) => quedan.has(p));
            return { v: vendidos.reduce((s, p) => s + p.v, 0), n: vendidos.length };
        }
        const i = Number(arg) - 1;
        if (!ps[i]) return null;
        const [p] = ps.splice(i, 1);
        return { v: p!.v, n: 1, nombre: p!.n };
    });
    if (!r || !r.n) return ctx.responder('💰 Uso: *#vender [nº]*, *#vender repetidos* o *#vender todo*');
    pagar(ctx, r.v);
    await ctx.responder(`💰 Vendiste ${'nombre' in r && r.nombre ? `*${r.nombre}*` : `*${r.n}* Pokémon`} por *${dinero(r.v)}*.`);
}

async function entrenar(ctx: Contexto): Promise<void> {
    if (ctx.args[0]?.toLowerCase() === 'piedra') {
        const i = Number(ctx.args[1]) - 1;
        const r = cambiarU(ctx.db, ctx.remitente, (u) => {
            const p = (u.pokemon as Poke[])[i];
            if (!p) return 'no';
            if (!(u.inv.piedra! > 0)) return 'sin';
            u.inv.piedra!--; p.piedra = true; return p.n;
        });
        if (r === 'no') return ctx.responder('🪨 Uso: *#entrenar piedra [nº]*');
        if (r === 'sin') return ctx.responder('🪨 No tienes Piedra eterna. Cómprala en la *#tienda*.');
        return ctx.responder(`🪨 *${r}* tiene la Piedra eterna: ya no evolucionará.`);
    }
    const i = Number(ctx.args[0]) - 1;
    const falta = esperar(ctx, 'entrenar', MIN);
    if (falta) return ctx.responder(`⏳ Tu Pokémon descansa. Vuelve en *${tiempo(falta)}*.`);
    const costo = 1_500;
    if (!cobrar(ctx, costo)) return ctx.responder(`💸 Entrenar cuesta *${dinero(costo)}*.`);
    const r = cambiarU(ctx.db, ctx.remitente, (u) => {
        const p = (u.pokemon as Poke[])[i];
        if (!p) return null;
        if (p.nv >= 100) return { p, max: true, evo: '' };
        const antes = p.n;
        p.nv = Math.min(100, p.nv + azar(1, 3));
        const ev = EVOLUCION[p.id];
        let evo = '';
        if (ev && !p.piedra && p.nv >= ev[1]) { p.id = ev[0]; p.n = NOMBRES[ev[0]]!; evo = `\n✨ ¡*${antes}* evolucionó a *${p.n}*!`; }
        p.cp = Math.round(poderBase(p.id) * p.nv * 10 * (0.9 + Math.random() * 0.2));
        p.v = valorDe(p.id, p.cp);
        return { p: { ...p }, max: false, evo };
    });
    if (!r) { pagar(ctx, costo); return ctx.responder('🏋️ Uso: *#entrenar [nº de tu #pokedex]* (cuesta ¥1.500)'); }
    if (r.max) { pagar(ctx, costo); return ctx.responder(`🏆 *${r.p.n}* ya está en nivel 100.`); }
    if (r.evo) return conImagen(ctx, r.p.id, `🏋️ Entrenaste a tu Pokémon: Nv.${r.p.nv} · CP ${r.p.cp}${r.evo}`);
    await ctx.responder(`🏋️ *${r.p.n}* subió a Nv.${r.p.nv} · CP *${r.p.cp}*`);
}

// ── Duelos ────────────────────────────────────────────────────
interface Reto { de: string; a: string; apuesta: number; mio: number; chat: string }
const retos = new Partidas<Reto>();

async function duelo(ctx: Contexto): Promise<void> {
    const v = objetivo(ctx);
    const nums = ctx.args.filter((a) => /^\d+k?$/.test(a));
    const apuesta = cantidad(nums[0]) ?? 0, mio = Number(nums[1] ?? 1) - 1;
    if (!v || v === ctx.remitente) return ctx.responder('⚔️ Uso: *#duelo @usuario [apuesta] [nº de tu Pokémon]*');
    const p = (leerU(ctx.db, ctx.remitente).pokemon as Poke[])[mio];
    if (!p) return ctx.responder('⚔️ No tienes ese Pokémon. Mira tu *#pokedex*.');
    if (apuesta && saldo(ctx) < apuesta && !ctx.esOwner) return ctx.responder('💸 No tienes para esa apuesta.');
    retos.set(v + '|' + ctx.chat, { de: ctx.remitente, a: v, apuesta, mio, chat: ctx.chat }, 3 * MIN);
    await ctx.responder(`⚔️ ${arroba(ctx.remitente)} reta a ${arroba(v)} con *${p.n}* (CP ${p.cp})${apuesta ? ` por *${dinero(apuesta)}*` : ''}.\n${arroba(v)}: *#aceptar [nº de tu Pokémon]* o *#rechazar* (3 min).`, [ctx.remitente, v]);
}

async function rechazar(ctx: Contexto): Promise<void> {
    const r = retos.get(ctx.remitente + '|' + ctx.chat);
    if (!r) return ctx.responder('⚔️ No tienes retos pendientes.');
    retos.delete(ctx.remitente + '|' + ctx.chat);
    await ctx.responder(`🏳️ ${arroba(ctx.remitente)} rechazó el duelo.`, [ctx.remitente, r.de]);
}

export function pelea(a: { n: string; cp: number }, b: { n: string; cp: number }): { ganaA: boolean; relato: string[] } {
    let va = 100, vb = 100;
    const relato: string[] = [];
    for (let t = 1; t <= 6 && va > 0 && vb > 0; t++) {
        const da = Math.round((a.cp / (a.cp + b.cp)) * azar(25, 45)), db = Math.round((b.cp / (a.cp + b.cp)) * azar(25, 45));
        vb -= da; va -= db;
        relato.push(`T${t}: ${a.n} −${da} ❤️${Math.max(0, vb)} · ${b.n} −${db} ❤️${Math.max(0, va)}`);
    }
    return { ganaA: va === vb ? prob(0.5) : va > vb, relato };
}

async function aceptar(ctx: Contexto): Promise<void> {
    const k = ctx.remitente + '|' + ctx.chat;
    const r = retos.get(k);
    if (!r) return ctx.responder('⚔️ No tienes retos pendientes.');
    const suyo = (leerU(ctx.db, ctx.remitente).pokemon as Poke[])[Number(ctx.args[0] ?? 1) - 1];
    const del = (leerU(ctx.db, r.de).pokemon as Poke[])[r.mio];
    if (!suyo || !del) return ctx.responder('⚔️ Elige un Pokémon que tengas: *#aceptar [nº]*');
    if (r.apuesta) {
        if (!cobrar(ctx, r.apuesta)) return ctx.responder('💸 No tienes para la apuesta.');
        ctx.db.tocarUsuario(r.de, '');
        if (ctx.db.sumarMonedas(r.de, -r.apuesta) === null) { pagar(ctx, r.apuesta); retos.delete(k); return ctx.responder('💸 El retador ya no tiene la apuesta. Duelo cancelado.'); }
    }
    retos.delete(k);
    const { ganaA, relato } = pelea(del, suyo);
    const ganador = ganaA ? r.de : ctx.remitente;
    if (r.apuesta) { ctx.db.sumarMonedas(ganador, r.apuesta * 2); }
    await responderConGif(ctx, 'punch', `⚔️ *${del.n}* vs *${suyo.n}*\n\n${relato.join('\n')}\n\n🏆 Gana ${arroba(ganador)}${r.apuesta ? ` y se lleva *${dinero(r.apuesta * 2)}*` : ''}.`, [r.de, ctx.remitente]);
}

// ── Intercambios (Pokémon y guerreros DBZ) ────────────────────
interface Trato { de: string; a: string; mio: number; suyo: number; col: 'pokemon' | 'guerreros' }
const tratos = new Partidas<Trato>();

async function intercambiar(ctx: Contexto): Promise<void> {
    const args = ctx.args.map((a) => a.toLowerCase());
    const k = ctx.remitente + '|' + ctx.chat;
    if (args[0] === 'aceptar' || args[0] === 'si' || args[0] === 'sí') {
        const t = tratos.get(k);
        if (!t) return ctx.responder('🔁 No tienes intercambios pendientes.');
        tratos.delete(k);
        const ok = ctx.db.transaccion(() => {
            const ua = leerU(ctx.db, t.de), ub = leerU(ctx.db, t.a);
            const ia = ua[t.col][t.mio], ib = ub[t.col][t.suyo];
            if (!ia || !ib) return false;
            ua[t.col][t.mio] = ib; ub[t.col][t.suyo] = ia;
            ctx.db.guardarDato('u', t.de, ua); ctx.db.guardarDato('u', t.a, ub);
            return [ia.n, ib.n];
        });
        if (!ok) return ctx.responder('🔁 Uno de los dos ya no existe. Intercambio cancelado.');
        return ctx.responder(`🔁 ¡Hecho! ${arroba(t.de)} recibió *${ok[1]}* y ${arroba(t.a)} recibió *${ok[0]}*.`, [t.de, t.a]);
    }
    const col: Trato['col'] = args[0] === 'dbz' ? 'guerreros' : 'pokemon';
    const v = objetivo(ctx);
    const nums = args.filter((a) => /^\d+$/.test(a)).map((n) => Number(n) - 1);
    if (!v || v === ctx.remitente || nums.length < 2) return ctx.responder(`🔁 Uso: *#intercambiar ${col === 'guerreros' ? 'dbz ' : ''}@usuario [tu nº] [su nº]*`);
    const a = leerU(ctx.db, ctx.remitente)[col][nums[0]!], b = leerU(ctx.db, v)[col][nums[1]!];
    if (!a || !b) return ctx.responder('🔁 Revisa los números (*#pokedex* / *#guerreros* y los del otro).');
    tratos.set(v + '|' + ctx.chat, { de: ctx.remitente, a: v, mio: nums[0]!, suyo: nums[1]!, col }, 3 * MIN);
    await ctx.responder(`🔁 ${arroba(ctx.remitente)} ofrece *${a.n}* por *${b.n}* de ${arroba(v)}.\n${arroba(v)}: *#intercambiar aceptar* (3 min).`, [ctx.remitente, v]);
}

// ── Gimnasio (jefe del grupo) ─────────────────────────────────
interface Jefe { id: number; vida: number; max: number; danos: Map<string, number> }
const jefes = new Partidas<Jefe>(1_000);
const PREMIO_GIMNASIO = 60_000;

async function gimnasio(ctx: Contexto): Promise<void> {
    let j = jefes.get(ctx.chat);
    if (!j) {
        const id = [144, 145, 146, 150, 151, 149, 130, 143][azar(0, 7)]!;
        const max = azar(8_000, 15_000);
        j = { id, vida: max, max, danos: new Map() };
        jefes.set(ctx.chat, j, 30 * MIN);
        return conImagen(ctx, id, `🏟️ *¡Jefe del gimnasio!* ${NOMBRES[id]} con *${max.toLocaleString('es-CO')}* de vida.\nAtáquenlo juntos con *#atacar [nº de tu Pokémon]*. Premio: ${dinero(PREMIO_GIMNASIO)} repartidos según el daño (30 min).`);
    }
    await ctx.responder(`🏟️ ${NOMBRES[j.id]}: ❤️ ${j.vida.toLocaleString('es-CO')}/${j.max.toLocaleString('es-CO')} · ${j.danos.size} entrenadores atacando.`);
}

async function atacar(ctx: Contexto): Promise<void> {
    const j = jefes.get(ctx.chat);
    if (!j) return ctx.responder('🏟️ No hay jefe. Invócalo con *#gimnasio*.');
    const p = (leerU(ctx.db, ctx.remitente).pokemon as Poke[])[Number(ctx.args[0] ?? 1) - 1];
    if (!p) return ctx.responder('🏟️ Uso: *#atacar [nº de tu Pokémon]*');
    const falta = esperar(ctx, 'atacar', 30_000);
    if (falta) return ctx.responder(`⏳ Tu Pokémon se recupera: *${tiempo(falta)}*.`);
    const dano = Math.round(p.cp * (0.5 + Math.random()));
    j.vida -= dano;
    j.danos.set(ctx.remitente, (j.danos.get(ctx.remitente) ?? 0) + dano);
    if (j.vida > 0) return ctx.responder(`💥 *${p.n}* hizo *${dano}* de daño. ❤️ Le queda ${j.vida.toLocaleString('es-CO')}.`);
    jefes.delete(ctx.chat);
    const total = [...j.danos.values()].reduce((a, b) => a + b, 0);
    const lineas = [...j.danos].sort((a, b) => b[1] - a[1]).map(([jid, d]) => {
        const g = Math.floor(PREMIO_GIMNASIO * d / total);
        ctx.db.tocarUsuario(jid, ''); ctx.db.sumarMonedas(jid, g);
        return `${arroba(jid)} — ${d} de daño → *${dinero(g)}*`;
    });
    anotar(ctx, 'juego');
    await ctx.responder(`🏆 *¡${NOMBRES[j.id]} fue derrotado!*\n\n${lineas.join('\n')}`, [...j.danos.keys()]);
}

// ── Subastas ──────────────────────────────────────────────────
interface Subasta { vendedor: string; poke: Poke; mejor: number; quien: string | null; fin: number }
const subastas = new Partidas<Subasta>(500);

async function subasta(ctx: Contexto): Promise<void> {
    if (subastas.get(ctx.chat)) return ctx.responder('🔨 Ya hay una subasta en curso. Puja con *#pujar [cantidad]*.');
    const i = Number(ctx.args[0]) - 1, base = cantidad(ctx.args[1]) ?? 1_000;
    const p = cambiarU(ctx.db, ctx.remitente, (u) => (u.pokemon as Poke[]).splice(i, 1)[0]);
    if (!p) return ctx.responder('🔨 Uso: *#subasta [nº de tu Pokémon] [precio base]*');
    const s: Subasta = { vendedor: ctx.remitente, poke: p, mejor: base, quien: null, fin: Date.now() + 3 * MIN };
    subastas.set(ctx.chat, s, 4 * MIN);
    const t = setTimeout(() => void cerrarSubasta(ctx, s).catch(() => {}), 3 * MIN);
    t.unref();
    await conImagen(ctx, p.id, `🔨 *Subasta* de ${arroba(ctx.remitente)}: *${p.n}* (CP ${p.cp})\nBase: *${dinero(base)}* · Termina en 3 min.\nPuja con *#pujar [cantidad]*`, [ctx.remitente]);
}

async function cerrarSubasta(ctx: Contexto, s: Subasta): Promise<void> {
    if (subastas.get(ctx.chat) !== s) return;
    subastas.delete(ctx.chat);
    const destino = s.quien ?? s.vendedor;
    cambiarU(ctx.db, destino, (u) => { u.pokemon.push(s.poke); });
    if (!s.quien) return ctx.enviarA(ctx.chat, { text: `🔨 Nadie pujó por *${s.poke.n}*. Vuelve a ${arroba(s.vendedor)}.`, mentions: [s.vendedor] });
    ctx.db.tocarUsuario(s.vendedor, ''); ctx.db.sumarMonedas(s.vendedor, s.mejor);
    await ctx.enviarA(ctx.chat, { text: `🔨 ¡Vendido! ${arroba(s.quien)} se lleva *${s.poke.n}* por *${dinero(s.mejor)}*.`, mentions: [s.quien, s.vendedor] });
}

async function pujar(ctx: Contexto): Promise<void> {
    const s = subastas.get(ctx.chat);
    if (!s || s.fin < Date.now()) return ctx.responder('🔨 No hay subasta abierta.');
    if (s.vendedor === ctx.remitente) return ctx.responder('🔨 No puedes pujar en tu propia subasta.');
    const n = cantidad(ctx.args[0]);
    if (!n || n <= s.mejor || (s.quien && n < s.mejor * 1.05)) return ctx.responder(`🔨 Tienes que pujar más de *${dinero(s.quien ? Math.ceil(s.mejor * 1.05) - 1 : s.mejor)}*.`);
    if (!cobrar(ctx, n)) return ctx.responder('💸 No te alcanza.');
    if (s.quien) { ctx.db.tocarUsuario(s.quien, ''); ctx.db.sumarMonedas(s.quien, s.mejor); } // se devuelve al anterior
    s.mejor = n; s.quien = ctx.remitente;
    await ctx.responder(`🔨 ${arroba(ctx.remitente)} puja *${dinero(n)}* por *${s.poke.n}*. Quedan ${tiempo(s.fin - Date.now())}.`, [ctx.remitente]);
}
