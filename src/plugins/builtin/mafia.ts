// Mafia (4 a 12 jugadores). Los roles llegan por privado. Noche (60 s): la mafia mata, el doctor salva,
// el detective investiga (todo por privado con #mafia matar/salvar/ver N). Día (90 s): el grupo vota con #mafia votar N.

import type { Contexto } from '../runtime.ts';
import { arroba, barajar, MIN, conAnimaciones } from '../lib/comun.ts';
import { conectarMafia } from './juegos.ts';

type Rol = 'mafia' | 'doctor' | 'detective' | 'aldeano';
interface Partida {
    chat: string; fase: 'sala' | 'noche' | 'dia' | 'fin'; jugadores: string[]; vivos: Set<string>; roles: Map<string, Rol>;
    accion: { matar?: string; salvar?: string }; votos: Map<string, string>; ronda: number; enviar: Contexto['enviarA']; creada: number;
}

const partidas = new Map<string, Partida>();       // chat → partida
const deJugador = new Map<string, string>();        // jid → chat (para órdenes por privado)
const NOCHE_MS = 60_000, DIA_MS = 90_000;

function limpiarViejas(): void {
    for (const [c, p] of partidas) if (Date.now() - p.creada > 60 * MIN) { partidas.delete(c); for (const j of p.jugadores) deJugador.delete(j); }
}

const lista = (p: Partida) => [...p.vivos].map((j, i) => `${i + 1}. ${arroba(j)}`).join('\n');
const porNumero = (p: Partida, n: string | undefined) => [...p.vivos][Number(n) - 1];

export async function ejecutar(original: Contexto): Promise<void> {
    const ctx = conAnimaciones(original);
    limpiarViejas();
    const [sub = '', arg] = ctx.args.map((a) => a.toLowerCase());
    if (sub === 'crear') return crear(ctx);
    if (sub === 'unirme') return unirse(ctx);
    if (sub === 'iniciar') return iniciar(ctx);
    if (['matar', 'salvar', 'ver'].includes(sub)) return nocturna(ctx, sub, arg);
    if (sub === 'votar') return votar(ctx, arg);
    const p = partidas.get(ctx.chat);
    if (p) return ctx.responder(`🕵️ *Mafia* — fase: *${p.fase}*, ronda ${p.ronda}\nVivos:\n${lista(p)}`, [...p.vivos]);
    await ctx.responder('🕵️ *Mafia*: *#mafia crear* → *#unirme* → *#iniciar* (4-12 jugadores).');
}

async function crear(ctx: Contexto): Promise<void> {
    if (!ctx.esGrupo) return ctx.responder('👥 La mafia se juega en grupo.');
    if (partidas.get(ctx.chat)) return ctx.responder('🕵️ Ya hay una partida aquí.');
    if (deJugador.has(ctx.remitente)) return ctx.responder('🕵️ Ya estás en otra partida.');
    partidas.set(ctx.chat, { chat: ctx.chat, fase: 'sala', jugadores: [ctx.remitente], vivos: new Set(), roles: new Map(), accion: {}, votos: new Map(), ronda: 0, enviar: ctx.enviarA, creada: Date.now() });
    deJugador.set(ctx.remitente, ctx.chat);
    await ctx.responder('🕵️ *Sala de Mafia abierta*. Únanse con *#unirme* y empiecen con *#iniciar* (mín. 4).\n_Tengan el privado con el bot abierto: ahí llegan los roles._');
}

async function unirse(ctx: Contexto): Promise<void> {
    const p = partidas.get(ctx.chat);
    if (!p || p.fase !== 'sala') return ctx.responder('🕵️ No hay sala de mafia abierta.');
    if (p.jugadores.includes(ctx.remitente)) return ctx.responder('✅ Ya estás dentro.');
    if (deJugador.has(ctx.remitente)) return ctx.responder('🕵️ Ya estás en otra partida.');
    if (p.jugadores.length >= 12) return ctx.responder('🚪 Sala llena.');
    p.jugadores.push(ctx.remitente);
    deJugador.set(ctx.remitente, ctx.chat);
    await ctx.responder(`✅ ${arroba(ctx.remitente)} entró a la mafia (${p.jugadores.length}).`, [ctx.remitente]);
}

async function iniciar(ctx: Contexto): Promise<void> {
    const p = partidas.get(ctx.chat);
    if (!p || p.fase !== 'sala') return ctx.responder('🕵️ No hay sala de mafia.');
    if (p.jugadores.length < 4) return ctx.responder('👥 Se necesitan al menos 4 jugadores.');
    const n = p.jugadores.length;
    const roles: Rol[] = [...Array(n >= 7 ? 2 : 1).fill('mafia'), 'doctor', 'detective'];
    while (roles.length < n) roles.push('aldeano');
    barajar(roles);
    p.jugadores.forEach((j, i) => { p.roles.set(j, roles[i]!); p.vivos.add(j); });
    const desc: Record<Rol, string> = {
        mafia: '🔪 Eres *MAFIA*. De noche escribe aquí *#mafia matar N*.', doctor: '💉 Eres el *DOCTOR*. De noche escribe aquí *#mafia salvar N*.',
        detective: '🔎 Eres el *DETECTIVE*. De noche escribe aquí *#mafia ver N*.', aldeano: '🧑‍🌾 Eres *ALDEANO*. Descubre a la mafia y vota de día.',
    };
    const mafiosos = p.jugadores.filter((j) => p.roles.get(j) === 'mafia');
    for (const j of p.jugadores) {
        const extra = p.roles.get(j) === 'mafia' && mafiosos.length > 1 ? `\nTu compañero: ${mafiosos.filter((m) => m !== j).map(arroba).join(', ')}` : '';
        await ctx.enviarA(j, { text: desc[p.roles.get(j)!] + extra, mentions: mafiosos }).catch(() => {});
    }
    await ctx.responder(`🕵️ *¡Empieza la Mafia!* Revisen su privado.\nHay ${mafiosos.length} mafioso(s), 1 doctor y 1 detective.`);
    await noche(p);
}

async function noche(p: Partida): Promise<void> {
    p.fase = 'noche'; p.ronda++; p.accion = {};
    await p.enviar(p.chat, { text: `🌙 *Noche ${p.ronda}* (60 s). Los roles actúan por privado.\n\n${lista(p)}`, mentions: [...p.vivos] });
    setTimeout(() => void amanecer(p).catch(() => {}), NOCHE_MS).unref();
}

async function nocturna(ctx: Contexto, que: string, n: string | undefined): Promise<void> {
    const chat = deJugador.get(ctx.remitente);
    const p = chat ? partidas.get(chat) : undefined;
    if (!p || p.fase !== 'noche') return ctx.responder('🌙 Ahora no es de noche.');
    if (ctx.esGrupo) return ctx.responder('🤫 ¡Eso se escribe por privado!');
    const rol = p.roles.get(ctx.remitente);
    if (!p.vivos.has(ctx.remitente)) return ctx.responder('💀 Estás muerto/a.');
    const obj = porNumero(p, n);
    if (!obj) return ctx.responder(`Elige un número:\n${lista(p)}`);
    if (que === 'matar' && rol === 'mafia') { p.accion.matar = obj; return ctx.responder(`🔪 Elegiste a ${arroba(obj)}.`); }
    if (que === 'salvar' && rol === 'doctor') { p.accion.salvar = obj; return ctx.responder(`💉 Protegerás a ${arroba(obj)}.`); }
    if (que === 'ver' && rol === 'detective') return ctx.responder(`🔎 ${arroba(obj)} ${p.roles.get(obj) === 'mafia' ? '*ES MAFIA* 🔪' : 'no es mafia.'}`);
    await ctx.responder('🚫 Tu rol no puede hacer eso.');
}

function terminado(p: Partida): string | null {
    const m = [...p.vivos].filter((j) => p.roles.get(j) === 'mafia').length;
    if (!m) return '🎉 *¡Ganó el pueblo!* La mafia fue eliminada.';
    if (m >= p.vivos.size - m) return '🔪 *¡Ganó la mafia!*';
    return null;
}

async function finalizar(p: Partida, texto: string): Promise<void> {
    p.fase = 'fin';
    partidas.delete(p.chat);
    for (const j of p.jugadores) deJugador.delete(j);
    const roles = p.jugadores.map((j) => `${arroba(j)}: ${p.roles.get(j)}`).join('\n');
    await p.enviar(p.chat, { text: `${texto}\n\n${roles}`, mentions: p.jugadores });
}

async function amanecer(p: Partida): Promise<void> {
    if (partidas.get(p.chat) !== p || p.fase !== 'noche') return;
    let texto = '☀️ *Amanece.* ';
    const v = p.accion.matar;
    if (v && v !== p.accion.salvar) { p.vivos.delete(v); texto += `${arroba(v)} fue asesinado/a. Era *${p.roles.get(v)}*.`; }
    else texto += v ? 'La mafia atacó, ¡pero el doctor salvó a la víctima! 💉' : 'Nadie murió esta noche.';
    const fin = terminado(p);
    if (fin) return finalizar(p, texto + '\n\n' + fin);
    p.fase = 'dia'; p.votos.clear();
    await p.enviar(p.chat, { text: `${texto}\n\n🗳️ Voten a quién expulsar (90 s): *#mafia votar N*\n${lista(p)}`, mentions: [...p.vivos, ...(v ? [v] : [])] });
    setTimeout(() => void anochecer(p).catch(() => {}), DIA_MS).unref();
}

async function votar(ctx: Contexto, n: string | undefined): Promise<void> {
    const p = partidas.get(ctx.chat);
    if (!p || p.fase !== 'dia') return ctx.responder('🗳️ Ahora no se vota.');
    if (!p.vivos.has(ctx.remitente)) return ctx.responder('💀 Los muertos no votan.');
    const obj = porNumero(p, n);
    if (!obj) return ctx.responder(`🗳️ Elige un número:\n${lista(p)}`, [...p.vivos]);
    p.votos.set(ctx.remitente, obj);
    await ctx.responder(`🗳️ Voto registrado (${p.votos.size}/${p.vivos.size}).`);
}

async function anochecer(p: Partida): Promise<void> {
    if (partidas.get(p.chat) !== p || p.fase !== 'dia') return;
    const cuenta = new Map<string, number>();
    for (const v of p.votos.values()) cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
    const orden = [...cuenta].sort((a, b) => b[1] - a[1]);
    let texto: string;
    if (!orden.length || (orden[1] && orden[1][1] === orden[0]![1])) texto = '🤷 No hubo acuerdo: nadie fue expulsado.';
    else { const e = orden[0]![0]; p.vivos.delete(e); texto = `⚖️ El pueblo expulsó a ${arroba(e)}. Era *${p.roles.get(e)}*.`; }
    const fin = terminado(p);
    if (fin) return finalizar(p, texto + '\n\n' + fin);
    await p.enviar(p.chat, { text: texto, mentions: orden.map((o) => o[0]) });
    await noche(p);
}

// #unirme y #iniciar (sin "mafia") también sirven si la sala abierta es de mafia.
conectarMafia(
    (chat) => (partidas.get(chat)?.fase === 'sala' ? unirse : null),
    (chat) => (partidas.get(chat)?.fase === 'sala' ? iniciar : null),
);
