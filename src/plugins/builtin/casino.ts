// Minijuegos de dinero y piedra, papel o tijera. Las partidas viven en memoria con vencimiento.

import type { Contexto } from '../runtime.ts';
import { dinero, azar, elegir, prob, arroba, MIN, cobrar, pagar, verSaldo, saldo, cantidad, anotar, Partidas, barajar, conAnimaciones } from '../lib/comun.ts';
import { PREGUNTAS } from '../lib/preguntas.ts';

const MIN_APUESTA = 100, MAX_APUESTA = 5_000_000;

/** Lee y cobra la apuesta. Devuelve null (y avisa) si no vale. */
async function apuesta(ctx: Contexto, arg: string | undefined, uso: string): Promise<number | null> {
    const n = cantidad(arg, Math.min(saldo(ctx), MAX_APUESTA));
    if (!n || n < MIN_APUESTA || n > MAX_APUESTA) { await ctx.responder(`🎰 Uso: *#${uso}* (apuesta de ${dinero(MIN_APUESTA)} a ${dinero(MAX_APUESTA)})`); return null; }
    if (!cobrar(ctx, n)) { await ctx.responder(`💸 No te alcanza. Tienes *${verSaldo(ctx)}*.`); return null; }
    anotar(ctx, 'apuesta');
    return n;
}

export async function ejecutar(original: Contexto): Promise<void> {
    const ctx = conAnimaciones(original);
    const fn = ({
        blackjack: blackjack, bj: blackjack, pedir: pedir, plantarse: plantarse, poker: poker, slot: slot, slots: slot,
        coinflip: coinflip, cf: coinflip, loteria: loteria, lotería: loteria, apostar: apostar, girar: girar,
        millonario: millonario, ruletarusa: ruletarusa, avion: avion, avión: avion, bajar: bajar,
        piedra: ppt, papel: ppt, tijera: ppt, tijeras: ppt,
    } as Record<string, (ctx: Contexto) => Promise<void>>)[ctx.comando];
    if (fn) await fn(ctx);
}

// ── Cartas ────────────────────────────────────────────────────
const PALOS = ['♠️', '♥️', '♦️', '♣️'], VALORES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
type Carta = { v: string; p: string };
const mazo = (): Carta[] => barajar(PALOS.flatMap((p) => VALORES.map((v) => ({ v, p }))));
const verCartas = (cs: Carta[]) => cs.map((c) => c.v + c.p).join(' ');

function puntos(cs: Carta[]): number {
    let t = 0, ases = 0;
    for (const c of cs) { if (c.v === 'A') { ases++; t += 11; } else t += ['J', 'Q', 'K'].includes(c.v) ? 10 : Number(c.v); }
    while (t > 21 && ases--) t -= 10;
    return t;
}

const bjs = new Partidas<{ mazo: Carta[]; yo: Carta[]; bot: Carta[]; apuesta: number }>();

async function blackjack(ctx: Contexto): Promise<void> {
    if (bjs.get(ctx.remitente)) return ctx.responder('🃏 Ya tienes una partida. Usa *#pedir* o *#plantarse*.');
    const n = await apuesta(ctx, ctx.args[0], 'blackjack [apuesta]');
    if (!n) return;
    const m = mazo();
    const p = { mazo: m, yo: [m.pop()!, m.pop()!], bot: [m.pop()!, m.pop()!], apuesta: n };
    if (puntos(p.yo) === 21) {
        const g = Math.floor(n * 2.5);
        pagar(ctx, g);
        return ctx.responder(`🃏 *¡BLACKJACK!* ${verCartas(p.yo)}\nGanaste *${dinero(g)}*`);
    }
    bjs.set(ctx.remitente, p, 5 * MIN);
    await ctx.responder(`🃏 *Blackjack* (${dinero(n)})\n\nTú: ${verCartas(p.yo)} = *${puntos(p.yo)}*\nBot: ${p.bot[0]!.v}${p.bot[0]!.p} 🂠\n\n*#pedir* o *#plantarse*`);
}

async function pedir(ctx: Contexto): Promise<void> {
    const p = bjs.get(ctx.remitente);
    if (!p) return ctx.responder('🃏 No tienes partida. Empieza con *#blackjack [apuesta]*.');
    p.yo.push(p.mazo.pop()!);
    const t = puntos(p.yo);
    if (t > 21) { bjs.delete(ctx.remitente); return ctx.responder(`🃏 ${verCartas(p.yo)} = *${t}*\n💥 Te pasaste. Perdiste *${dinero(p.apuesta)}*.`); }
    if (t === 21) return plantarse(ctx);
    await ctx.responder(`🃏 Tú: ${verCartas(p.yo)} = *${t}*\n*#pedir* o *#plantarse*`);
}

async function plantarse(ctx: Contexto): Promise<void> {
    const p = bjs.get(ctx.remitente);
    if (!p) return ctx.responder('🃏 No tienes partida.');
    bjs.delete(ctx.remitente);
    while (puntos(p.bot) < 17) p.bot.push(p.mazo.pop()!);
    const yo = puntos(p.yo), bot = puntos(p.bot);
    let fin: string;
    if (bot > 21 || yo > bot) { pagar(ctx, p.apuesta * 2); fin = `🎉 Ganaste *${dinero(p.apuesta * 2)}*`; anotar(ctx, 'juego'); }
    else if (yo === bot) { pagar(ctx, p.apuesta); fin = '🤝 Empate: te devuelvo la apuesta.'; }
    else fin = `😢 Perdiste *${dinero(p.apuesta)}*`;
    await ctx.responder(`🃏 Tú: ${verCartas(p.yo)} = *${yo}*\nBot: ${verCartas(p.bot)} = *${bot}*\n\n${fin}`);
}

// ── Póker (mano contra mano) ──────────────────────────────────
function valorMano(cs: Carta[]): [number, string] {
    const orden = (v: string) => VALORES.indexOf(v) === 0 ? 14 : VALORES.indexOf(v) + 1;
    const vs = cs.map((c) => orden(c.v)).sort((a, b) => b - a);
    const cuenta = new Map<number, number>();
    for (const v of vs) cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
    const grupos = [...cuenta.values()].sort((a, b) => b - a);
    const color = cs.every((c) => c.p === cs[0]!.p);
    const escalera = new Set(vs).size === 5 && (vs[0]! - vs[4]! === 4 || vs.join() === '14,5,4,3,2');
    const desempate = [...cuenta].sort((a, b) => b[1] - a[1] || b[0] - a[0]).reduce((s, [v]) => s * 15 + v, 0) / 1e7;
    if (escalera && color) return [8 + desempate, 'Escalera de color'];
    if (grupos[0] === 4) return [7 + desempate, 'Póker'];
    if (grupos[0] === 3 && grupos[1] === 2) return [6 + desempate, 'Full'];
    if (color) return [5 + desempate, 'Color'];
    if (escalera) return [4 + desempate, 'Escalera'];
    if (grupos[0] === 3) return [3 + desempate, 'Trío'];
    if (grupos[0] === 2 && grupos[1] === 2) return [2 + desempate, 'Doble par'];
    if (grupos[0] === 2) return [1 + desempate, 'Par'];
    return [desempate, 'Carta alta'];
}

async function poker(ctx: Contexto): Promise<void> {
    const n = await apuesta(ctx, ctx.args[0], 'poker [apuesta]');
    if (!n) return;
    const m = mazo();
    const yo = m.splice(0, 5), bot = m.splice(0, 5);
    const [vy, ny] = valorMano(yo), [vb, nb] = valorMano(bot);
    let fin: string;
    if (vy > vb) { pagar(ctx, n * 2); fin = `🎉 Ganaste *${dinero(n * 2)}*`; anotar(ctx, 'juego'); }
    else if (vy === vb) { pagar(ctx, n); fin = '🤝 Empate.'; }
    else fin = `😢 Perdiste *${dinero(n)}*`;
    await ctx.responder(`♠️ *Póker*\n\nTú: ${verCartas(yo)} → *${ny}*\nBot: ${verCartas(bot)} → *${nb}*\n\n${fin}`);
}

// ── Tragamonedas, moneda, lotería ─────────────────────────────
const SIMBOLOS = ['🍒', '🍋', '🍇', '🔔', '⭐', '💎'];

async function slot(ctx: Contexto): Promise<void> {
    const n = await apuesta(ctx, ctx.args[0], 'slot [apuesta]');
    if (!n) return;
    const r = [elegir(SIMBOLOS), elegir(SIMBOLOS), elegir(SIMBOLOS)];
    const iguales = new Set(r).size;
    let g = 0;
    if (iguales === 1) g = n * (r[0] === '💎' ? 10 : 6);
    else if (iguales === 2) g = Math.floor(n * 1.5);
    if (g) pagar(ctx, g);
    await ctx.responder(`🎰 | ${r.join(' | ')} |\n\n${g ? `🎉 Ganaste *${dinero(g)}*` : `😢 Perdiste *${dinero(n)}*`}`);
}

async function coinflip(ctx: Contexto): Promise<void> {
    const lado = (ctx.args[0] ?? '').toLowerCase();
    if (!['cara', 'sello', 'cruz'].includes(lado)) return ctx.responder('🪙 Uso: *#coinflip cara 1000* o *#coinflip sello 1000*');
    const n = await apuesta(ctx, ctx.args[1], 'coinflip [cara/sello] [apuesta]');
    if (!n) return;
    const sale = prob(0.5) ? 'cara' : 'sello';
    const gano = sale === (lado === 'cruz' ? 'sello' : lado);
    if (gano) pagar(ctx, n * 2);
    await ctx.responder(`🪙 Salió *${sale}*. ${gano ? `🎉 Ganaste *${dinero(n * 2)}*` : `😢 Perdiste *${dinero(n)}*`}`);
}

async function loteria(ctx: Contexto): Promise<void> {
    const elegido = Number(ctx.args[0]);
    if (!Number.isInteger(elegido) || elegido < 1 || elegido > 20) return ctx.responder('🎟️ Uso: *#loteria [1-20]* (boleto $1.000, premio $15.000)');
    if (!cobrar(ctx, 1_000)) return ctx.responder('💸 El boleto cuesta *$1.000*.');
    anotar(ctx, 'apuesta');
    const sale = azar(1, 20);
    if (sale === elegido) pagar(ctx, 15_000);
    await ctx.responder(`🎟️ Número ganador: *${sale}*. ${sale === elegido ? '🎉 ¡Ganaste *$15.000*!' : 'Suerte para la próxima.'}`);
}

// ── Ruleta del grupo ──────────────────────────────────────────
const ROJOS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const mesas = new Partidas<{ apuestas: { jid: string; a: string; n: number }[]; abre: number }>();

async function apostar(ctx: Contexto): Promise<void> {
    const a = (ctx.args[0] ?? '').toLowerCase();
    const valida = ['rojo', 'negro', 'par', 'impar'].includes(a) || (/^\d+$/.test(a) && Number(a) <= 36);
    if (!valida) return ctx.responder('🎡 Uso: *#apostar rojo 1000* (rojo, negro, par, impar o un número 0-36). Luego *#girar*.');
    const n = await apuesta(ctx, ctx.args[1], 'apostar [opción] [cantidad]');
    if (!n) return;
    const mesa = mesas.get(ctx.chat) ?? { apuestas: [], abre: Date.now() };
    mesa.apuestas.push({ jid: ctx.remitente, a, n });
    mesas.set(ctx.chat, mesa, 10 * MIN);
    await ctx.responder(`🎡 Apuesta de ${arroba(ctx.remitente)}: *${dinero(n)}* a *${a}*. (${mesa.apuestas.length} en la mesa)\nCualquiera escribe *#girar* para lanzar.`, [ctx.remitente]);
}

async function girar(ctx: Contexto): Promise<void> {
    const mesa = mesas.get(ctx.chat);
    if (!mesa?.apuestas.length) return ctx.responder('🎡 No hay apuestas. Usa *#apostar rojo 1000*.');
    mesas.delete(ctx.chat);
    const sale = azar(0, 36);
    const color = sale === 0 ? 'verde' : ROJOS.has(sale) ? 'rojo' : 'negro';
    const lineas: string[] = [];
    for (const ap of mesa.apuestas) {
        let mult = 0;
        if (/^\d+$/.test(ap.a)) mult = Number(ap.a) === sale ? 36 : 0;
        else if (sale !== 0 && (ap.a === color || (ap.a === 'par' && sale % 2 === 0) || (ap.a === 'impar' && sale % 2 === 1))) mult = 2;
        if (mult) { ctx.db.tocarUsuario(ap.jid, ''); ctx.db.sumarMonedas(ap.jid, ap.n * mult); }
        lineas.push(`${mult ? '✅' : '❌'} ${arroba(ap.jid)} (${ap.a}) ${mult ? '+' + dinero(ap.n * mult) : '-' + dinero(ap.n)}`);
    }
    await ctx.responder(`🎡 Salió *${sale} ${color === 'rojo' ? '🔴' : color === 'negro' ? '⚫' : '🟢'}*\n\n${lineas.join('\n')}`, mesa.apuestas.map((a) => a.jid));
}

// ── ¿Quién quiere ser millonario? ─────────────────────────────
const ESCALA = [500, 1_000, 2_000, 3_000, 5_000, 8_000, 12_000, 20_000, 32_000, 50_000];
const millos = new Partidas<{ paso: number; correcta: string; opciones: string[]; usadas: Set<number>; comodin5050: boolean; publico: boolean }>();

function siguientePregunta(paso: number, usadas: Set<number>): { i: number; opciones: string[]; correcta: string; texto: string } {
    const nivel = paso < 4 ? 1 : paso < 7 ? 2 : 3;
    const cand = PREGUNTAS.map((q, i) => ({ q, i })).filter((x) => x.q.nivel === nivel && !usadas.has(x.i));
    const { q, i } = elegir(cand.length ? cand : PREGUNTAS.map((q, i) => ({ q, i })));
    const opciones = barajar([...q.o]);
    return { i, opciones, correcta: q.o[0], texto: q.p };
}

async function millonario(ctx: Contexto): Promise<void> {
    if (millos.get(ctx.remitente)) return ctx.responder('💰 Ya estás jugando. Responde con *a, b, c o d* (sin #), *50* o *publico*, o *retirarme*.');
    const usadas = new Set<number>();
    const q = siguientePregunta(0, usadas);
    usadas.add(q.i);
    const estado = { paso: 0, correcta: q.correcta, opciones: q.opciones, usadas, comodin5050: true, publico: true };
    millos.set(ctx.remitente, estado, 15 * MIN);
    const yo = ctx.remitente;
    const mostrar = (texto: string, ops: string[]) => `❓ *Pregunta ${estado.paso + 1}/10* por ${dinero(ESCALA[estado.paso]!)}\n\n${texto}\n\n${ops.map((o, i) => `${'abcd'[i]}) ${o}`).join('\n')}`;
    let textoActual = q.texto;
    ctx.escuchar('millo:' + yo, 15 * MIN, async (r) => {
        if (r.remitente !== yo) return false;
        const e = millos.get(yo);
        if (!e) { ctx.dejarDeEscuchar('millo:' + yo); return false; }
        const t = r.texto.toLowerCase().trim();
        const ganado = e.paso ? ESCALA[e.paso - 1]! : 0;
        if (t === 'retirarme' || t === 'retirar') {
            millos.delete(yo); ctx.dejarDeEscuchar('millo:' + yo);
            if (ganado) { ctx.db.tocarUsuario(yo, ''); ctx.db.sumarMonedas(yo, ganado); }
            await r.responder(`🏳️ Te retiraste con *${dinero(ganado)}*.`); return true;
        }
        if (t === '50' || t === '50/50') {
            if (!e.comodin5050) { await r.responder('🚫 Ya usaste el 50/50.'); return true; }
            e.comodin5050 = false;
            const malas = barajar(e.opciones.filter((o) => o !== e.correcta)).slice(0, 2);
            await r.responder('✂️ 50/50:\n' + e.opciones.map((o, i) => malas.includes(o) ? null : `${'abcd'[i]}) ${o}`).filter(Boolean).join('\n')); return true;
        }
        if (t === 'publico' || t === 'público') {
            if (!e.publico) { await r.responder('🚫 Ya usaste al público.'); return true; }
            e.publico = false;
            const votos = e.opciones.map((o) => (o === e.correcta ? azar(40, 70) : azar(5, 25)));
            const total = votos.reduce((a, b) => a + b, 0);
            await r.responder('👥 El público dice:\n' + e.opciones.map((o, i) => `${'abcd'[i]}) ${Math.round(votos[i]! * 100 / total)} %`).join('\n')); return true;
        }
        const idx = 'abcd'.indexOf(t);
        if (t.length !== 1 || idx < 0) return false;
        if (e.opciones[idx] !== e.correcta) {
            millos.delete(yo); ctx.dejarDeEscuchar('millo:' + yo);
            const seguro = e.paso >= 5 ? ESCALA[4]! : 0;
            if (seguro) { ctx.db.tocarUsuario(yo, ''); ctx.db.sumarMonedas(yo, seguro); }
            await r.responder(`❌ Era *${e.correcta}*. ${seguro ? `Te llevas el seguro: *${dinero(seguro)}*.` : 'Te vas sin nada.'}`); return true;
        }
        e.paso++;
        if (e.paso >= 10) {
            millos.delete(yo); ctx.dejarDeEscuchar('millo:' + yo);
            ctx.db.tocarUsuario(yo, ''); ctx.db.sumarMonedas(yo, ESCALA[9]!);
            await r.responder(`🏆 *¡ERES MILLONARIO!* Ganaste *${dinero(ESCALA[9]!)}*.`); return true;
        }
        const n = siguientePregunta(e.paso, e.usadas);
        e.usadas.add(n.i); e.correcta = n.correcta; e.opciones = n.opciones; textoActual = n.texto;
        await r.responder(`✅ ¡Correcto! Llevas *${dinero(ESCALA[e.paso - 1]!)}*.\n\n` + mostrar(textoActual, e.opciones)); return true;
    });
    await ctx.responder('💰 *¿Quién quiere ser millonario?*\nResponde *a/b/c/d* (sin #). Comodines: *50* y *publico*. *retirarme* para irte con lo ganado.\n\n' + mostrar(textoActual, q.opciones));
}

// ── Ruleta rusa y avión ───────────────────────────────────────
async function ruletarusa(ctx: Contexto): Promise<void> {
    const n = await apuesta(ctx, ctx.args[0], 'ruletarusa [apuesta]');
    if (!n) return;
    if (azar(1, 6) === 1) return ctx.responder(`🔫 *¡BANG!* 💀 Perdiste *${dinero(n)}*.`);
    const g = Math.floor(n * 1.2);
    pagar(ctx, g);
    await ctx.responder(`🔫 *Click…* Sobreviviste 😮‍💨 Ganaste *${dinero(g - n)}* (+20 %).`);
}

const vuelos = new Partidas<{ n: number; inicio: number; cae: number }>();

async function avion(ctx: Contexto): Promise<void> {
    if (vuelos.get(ctx.remitente)) return ctx.responder('✈️ Ya estás volando. ¡Escribe *#bajar*!');
    const n = await apuesta(ctx, ctx.args[0], 'avion [apuesta]');
    if (!n) return;
    // Multiplicador donde cae: distribución típica de "crash" (casa con ~4 % de ventaja).
    const cae = Math.max(1, Math.floor((0.96 / (1 - Math.random())) * 100) / 100);
    vuelos.set(ctx.remitente, { n, inicio: Date.now(), cae }, 2 * MIN);
    await ctx.responder(`✈️ ¡Despegó con *${dinero(n)}*! El multiplicador sube *0,1x por segundo*.\nEscribe *#bajar* antes de que caiga.`);
}

async function bajar(ctx: Contexto): Promise<void> {
    const v = vuelos.get(ctx.remitente);
    if (!v) return ctx.responder('✈️ No estás volando. Usa *#avion [apuesta]*.');
    vuelos.delete(ctx.remitente);
    const mult = Math.floor((1 + (Date.now() - v.inicio) / 10_000) * 100) / 100;
    if (mult >= v.cae) return ctx.responder(`💥 El avión cayó en *${v.cae.toFixed(2)}x*. Perdiste *${dinero(v.n)}*.`);
    const g = Math.floor(v.n * mult);
    pagar(ctx, g);
    await ctx.responder(`🪂 Bajaste en *${mult.toFixed(2)}x* (caía en ${v.cae.toFixed(2)}x). Recibes *${dinero(g)}*.`);
}

// ── Piedra, papel o tijera ────────────────────────────────────
async function ppt(ctx: Contexto): Promise<void> {
    const yo = ctx.comando.startsWith('tijera') ? 'tijera' : ctx.comando;
    const bot = elegir(['piedra', 'papel', 'tijera']);
    const e = { piedra: '🪨', papel: '📄', tijera: '✂️' } as Record<string, string>;
    const gana = (a: string, b: string) => (a === 'piedra' && b === 'tijera') || (a === 'papel' && b === 'piedra') || (a === 'tijera' && b === 'papel');
    let fin = '🤝 ¡Empate!';
    if (gana(yo, bot)) { fin = '🎉 ¡Ganaste! +$500'; pagar(ctx, 500); anotar(ctx, 'juego'); }
    else if (gana(bot, yo)) fin = '😝 ¡Gané yo!';
    await ctx.responder(`${e[yo]} vs ${e[bot]}\n${fin}`);
}
