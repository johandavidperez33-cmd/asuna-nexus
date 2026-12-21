// Social y comunidad: matrimonio, BFF, confesiones anónimas, cumpleaños, niveles, logros, reglas, AFK y ship.

import type { Contexto } from '../runtime.ts';
import { dinero, arroba, tiempo, HORA, DIA, MIN, leerU, cambiarU, cobrar, pagar, objetivo, cantidad, Partidas } from '../lib/comun.ts';
import { nivelDe } from './economia.ts';

const propuestas = new Partidas<{ de: string; tipo: 'casar' | 'bff' }>(2_000);

export async function ejecutar(ctx: Contexto): Promise<void> {
    const fn = ({
        casar: casar, acepto: responderPropuesta, rechazo: responderPropuesta, pareja: pareja, divorcio: divorcio,
        bff: bff, unbff: unbff, aceptarbff: responderPropuesta, rechazarbff: responderPropuesta,
        confesion: confesion, confesión: confesion, cumple: cumple, cumples: cumples, nivel: nivel, niveles: niveles,
        logros: logros, reglas: reglas, afk: afk, ship: ship,
    } as Record<string, (c: Contexto) => Promise<void>>)[ctx.comando];
    if (fn) await fn(ctx);
}

// ── Matrimonio y BFF ──────────────────────────────────────────
async function casar(ctx: Contexto): Promise<void> {
    const v = objetivo(ctx);
    if (!v || v === ctx.remitente) return ctx.responder('💍 Uso: *#casar @usuario*');
    const yo = leerU(ctx.db, ctx.remitente), el = leerU(ctx.db, v);
    if (yo.pareja) return ctx.responder('💍 Ya estás casado/a. 👀');
    if (el.pareja) return ctx.responder(`💔 ${arroba(v)} ya está casado/a.`, [v]);
    if (!(yo.inv.anillo! > 0) && !ctx.esOwner) return ctx.responder('💍 Necesitas un anillo: *#comprar anillo* ($50.000).');
    propuestas.set(v + '|' + ctx.chat, { de: ctx.remitente, tipo: 'casar' }, 5 * MIN);
    await ctx.responder(`💍 ${arroba(ctx.remitente)} le propone matrimonio a ${arroba(v)} 💐\n${arroba(v)}: *#acepto* o *#rechazo*`, [ctx.remitente, v]);
}

async function bff(ctx: Contexto): Promise<void> {
    const v = objetivo(ctx);
    if (!v || v === ctx.remitente) return ctx.responder('🤝 Uso: *#bff @usuario*');
    if (leerU(ctx.db, ctx.remitente).bff) return ctx.responder('🤝 Ya tienes BFF. Usa *#unbff* primero.');
    propuestas.set(v + '|' + ctx.chat, { de: ctx.remitente, tipo: 'bff' }, 5 * MIN);
    await ctx.responder(`🤝 ${arroba(ctx.remitente)} quiere ser BFF de ${arroba(v)}.\n${arroba(v)}: *#aceptarbff* o *#rechazarbff*`, [ctx.remitente, v]);
}

async function responderPropuesta(ctx: Contexto): Promise<void> {
    const k = ctx.remitente + '|' + ctx.chat;
    const p = propuestas.get(k);
    const esBff = ctx.comando.endsWith('bff');
    if (!p || (p.tipo === 'bff') !== esBff) return ctx.responder('💌 No tienes propuestas pendientes.');
    propuestas.delete(k);
    const acepta = ctx.comando === 'acepto' || ctx.comando === 'aceptarbff';
    if (!acepta) return ctx.responder(`💔 ${arroba(ctx.remitente)} rechazó a ${arroba(p.de)}.`, [ctx.remitente, p.de]);
    if (p.tipo === 'bff') {
        cambiarU(ctx.db, p.de, (u) => { u.bff = ctx.remitente; });
        cambiarU(ctx.db, ctx.remitente, (u) => { u.bff = p.de; });
        return ctx.responder(`🤝 ¡${arroba(p.de)} y ${arroba(ctx.remitente)} ahora son BFF! 💛`, [ctx.remitente, p.de]);
    }
    const ok = cambiarU(ctx.db, p.de, (u) => { if (u.pareja) return false; if (u.inv.anillo) u.inv.anillo--; u.pareja = ctx.remitente; return true; });
    if (!ok) return ctx.responder('💍 La propuesta ya no es válida.');
    cambiarU(ctx.db, ctx.remitente, (u) => { u.pareja = p.de; });
    ctx.db.guardarDato('pareja', [p.de, ctx.remitente].sort().join('|'), { banco: 0, desde: Date.now() });
    await ctx.responder(`💒 *¡Vivan los novios!* ${arroba(p.de)} y ${arroba(ctx.remitente)} se casaron 💍🎉`, [ctx.remitente, p.de]);
}

async function pareja(ctx: Contexto): Promise<void> {
    const u = leerU(ctx.db, ctx.remitente);
    if (!u.pareja) return ctx.responder('💔 No estás casado/a. *#casar @usuario*');
    const k = [ctx.remitente, u.pareja].sort().join('|');
    const [sub, nRaw] = ctx.args.map((a) => a.toLowerCase());
    const n = cantidad(nRaw);
    if (sub === 'depositar' && n) {
        if (!cobrar(ctx, n)) return ctx.responder('💸 No te alcanza.');
        const b = ctx.db.cambiarDato('pareja', k, { banco: 0, desde: Date.now() }, (c) => (c.banco += n));
        return ctx.responder(`💞 Depositaste *${dinero(n)}*. Cuenta compartida: *${dinero(b)}*`);
    }
    if (sub === 'retirar' && n) {
        const ok = ctx.db.cambiarDato('pareja', k, { banco: 0, desde: Date.now() }, (c) => { if (c.banco < n) return false; c.banco -= n; return true; });
        if (!ok) return ctx.responder('💸 No hay tanto en la cuenta compartida.');
        pagar(ctx, n);
        return ctx.responder(`💞 Retiraste *${dinero(n)}* de la cuenta compartida.`);
    }
    const c = ctx.db.dato('pareja', k, { banco: 0, desde: Date.now() });
    await ctx.responder(`💑 Casado/a con ${arroba(u.pareja)} hace *${tiempo(Date.now() - c.desde)}*\n💞 Cuenta compartida: *${dinero(c.banco)}*\n\n#pareja depositar N · #pareja retirar N · #divorcio`, [u.pareja]);
}

async function divorcio(ctx: Contexto): Promise<void> {
    const u = leerU(ctx.db, ctx.remitente);
    if (!u.pareja) return ctx.responder('💔 No estás casado/a.');
    const otro = u.pareja, k = [ctx.remitente, otro].sort().join('|');
    const c = ctx.db.dato('pareja', k, { banco: 0, desde: 0 });
    const mitad = Math.floor(c.banco / 2);
    for (const j of [ctx.remitente, otro]) { cambiarU(ctx.db, j, (x) => { x.pareja = ''; }); if (mitad) { ctx.db.tocarUsuario(j, ''); ctx.db.sumarMonedas(j, mitad); } }
    ctx.db.borrarDato('pareja', k);
    await ctx.responder(`💔 ${arroba(ctx.remitente)} y ${arroba(otro)} se divorciaron.${mitad ? ` La cuenta se repartió: ${dinero(mitad)} c/u.` : ''}`, [ctx.remitente, otro]);
}

async function unbff(ctx: Contexto): Promise<void> {
    const u = leerU(ctx.db, ctx.remitente);
    if (!u.bff) return ctx.responder('🤝 No tienes BFF.');
    const otro = u.bff;
    cambiarU(ctx.db, ctx.remitente, (x) => { x.bff = ''; });
    cambiarU(ctx.db, otro, (x) => { if (x.bff === ctx.remitente) x.bff = ''; });
    await ctx.responder(`💔 ${arroba(ctx.remitente)} ya no es BFF de ${arroba(otro)}.`, [otro]);
}

// ── Confesiones ───────────────────────────────────────────────
async function confesion(ctx: Contexto): Promise<void> {
    if (ctx.esGrupo) return ctx.responder('🤫 Escríbeme la confesión por *privado* y la publico anónima en tu grupo.');
    const texto = ctx.args.join(' ').trim();
    if (texto.length < 5) return ctx.responder('🤫 Uso (en privado): *#confesion [lo que quieras confesar]*');
    const grupo = ctx.db.ultimoGrupo(ctx.remitente);
    if (!grupo) return ctx.responder('🤫 No sé en qué grupo publicarla: escribe algo en tu grupo primero.');
    await ctx.enviarA(grupo, { text: `💌 *Confesión anónima*\n\n"${texto.slice(0, 1_000)}"` });
    await ctx.responder('✅ Publiqué tu confesión de forma anónima.');
}

// ── Cumpleaños ────────────────────────────────────────────────
const hoyDDMM = () => { const d = new Date(Date.now() - 5 * HORA); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };

async function cumple(ctx: Contexto): Promise<void> {
    const m = (ctx.args[0] ?? '').match(/^(\d{1,2})\/(\d{1,2})$/);
    const u = leerU(ctx.db, ctx.remitente);
    if (!m) {
        if (u.cumple === hoyDDMM()) {
            const año = new Date().getUTCFullYear();
            if (u.esp.regaloCumple !== año) {
                cambiarU(ctx.db, ctx.remitente, (x) => { x.esp.regaloCumple = año; });
                pagar(ctx, 50_000);
                return ctx.responder(`🎂🎉 *¡FELIZ CUMPLEAÑOS* ${arroba(ctx.remitente)}! Tu regalo: *$50.000* 🎁`, [ctx.remitente]);
            }
        }
        return ctx.responder(u.cumple ? `🎂 Tu cumpleaños: *${u.cumple}*. Ese día escribe *#cumple* para tu regalo 🎁` : '🎂 Uso: *#cumple dd/mm* (ej: #cumple 25/12)');
    }
    const d = Number(m[1]), mes = Number(m[2]);
    if (mes < 1 || mes > 12 || d < 1 || d > 31) return ctx.responder('🎂 Fecha inválida. Ej: *#cumple 25/12*');
    const f = `${String(d).padStart(2, '0')}/${String(mes).padStart(2, '0')}`;
    cambiarU(ctx.db, ctx.remitente, (x) => { x.cumple = f; });
    await ctx.responder(`🎂 Guardé tu cumpleaños: *${f}*. Ese día escribe *#cumple* y recibes un regalo.`);
}

async function cumples(ctx: Contexto): Promise<void> {
    const miembros = ctx.esGrupo ? await ctx.participantes() : [ctx.remitente];
    const hoy = hoyDDMM();
    const dias = (f: string) => { const [d, m] = f.split('/').map(Number); const ahora = new Date(Date.now() - 5 * HORA); let t = Date.UTC(ahora.getUTCFullYear(), m! - 1, d!); if (t < Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate())) t = Date.UTC(ahora.getUTCFullYear() + 1, m! - 1, d!); return Math.round((t - Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate())) / DIA); };
    const l = miembros.slice(0, 1_000).map((j) => ({ j, c: leerU(ctx.db, j).cumple })).filter((x) => x.c).map((x) => ({ ...x, d: dias(x.c) })).sort((a, b) => a.d - b.d).slice(0, 15);
    if (!l.length) return ctx.responder('🎂 Nadie ha guardado su cumpleaños. *#cumple dd/mm*');
    await ctx.responder('🎂 *Próximos cumpleaños*\n\n' + l.map((x) => `${x.c === hoy ? '🎉' : '•'} ${arroba(x.j)} — ${x.c}${x.c === hoy ? ' *¡HOY!*' : ` (en ${x.d} días)`}`).join('\n'), l.map((x) => x.j));
}

// ── Niveles y logros ──────────────────────────────────────────
async function nivel(ctx: Contexto): Promise<void> {
    if (!ctx.esGrupo) return ctx.responder('📈 Los niveles son por grupo.');
    const quien = objetivo(ctx) ?? ctx.remitente;
    const a = ctx.db.actividadDe(ctx.chat, quien);
    const msj = a?.mensajes ?? 0, nv = nivelDe(msj), sig = nv * nv * 10;
    const barra = Math.round(((msj - (nv - 1) ** 2 * 10) / (sig - (nv - 1) ** 2 * 10)) * 10);
    await ctx.responder(`📈 ${arroba(quien)} — Nivel *${nv}*\n${'▰'.repeat(barra)}${'▱'.repeat(10 - barra)} ${msj}/${sig} mensajes`, [quien]);
}

async function niveles(ctx: Contexto): Promise<void> {
    if (!ctx.esGrupo) return ctx.responder('📈 Los niveles son por grupo.');
    const l = ctx.db.actividad(ctx.chat, 'mensajes', 10);
    await ctx.responder('📈 *Top niveles del grupo*\n\n' + (l.map((a, i) => `${i + 1}. ${arroba(a.jid)} — Nv.*${nivelDe(a.mensajes)}* (${a.mensajes})`).join('\n') || '_Nadie todavía._'), l.map((a) => a.jid));
}

const LOGROS: [string, string, (s: Record<string, number>, u: ReturnType<typeof leerU>) => boolean][] = [
    ['💼', 'Trabajador: 50 trabajos', (s) => (s.work ?? 0) >= 50],
    ['🦹', 'Criminal: 25 crímenes', (s) => (s.crime ?? 0) >= 25],
    ['🎰', 'Apostador: 100 apuestas', (s) => (s.apuesta ?? 0) >= 100],
    ['🏆', 'Campeón: 20 juegos ganados', (s) => (s.juego ?? 0) >= 20],
    ['🐾', 'Entrenador: 50 Pokémon', (s) => (s.pokemon ?? 0) >= 50],
    ['🌸', 'Coleccionista: 25 waifus', (s) => (s.waifu ?? 0) >= 25],
    ['🔥', 'Constante: racha de 7 días', (_s, u) => u.racha >= 7],
    ['🏦', 'Ahorrador: $1.000.000 en el banco', (_s, u) => u.banco >= 1_000_000],
    ['💍', 'Casado/a', (_s, u) => !!u.pareja],
    ['🏰', 'Escalador: piso 50 de Aincrad', (_s, u) => u.mazmorra.piso >= 50],
];

async function logros(ctx: Contexto): Promise<void> {
    const quien = objetivo(ctx) ?? ctx.remitente;
    const u = leerU(ctx.db, quien);
    const l = LOGROS.map(([e, n, ok]) => `${ok(u.stats, u) ? e : '🔒'} ${n}`);
    await ctx.responder(`🏅 *Logros de ${arroba(quien)}* (${LOGROS.filter(([, , ok]) => ok(u.stats, u)).length}/${LOGROS.length})\n\n${l.join('\n')}`, [quien]);
}

async function reglas(ctx: Contexto): Promise<void> {
    const r = ctx.esGrupo ? (ctx.db.grupo(ctx.chat)?.ajustes.reglas as string | undefined) : undefined;
    await ctx.responder(r ? `📜 *Reglas del grupo*\n\n${r}` : '📜 Este grupo no tiene reglas guardadas. Un admin las pone con *#reglas poner [texto]*.');
}

// ── AFK ───────────────────────────────────────────────────────
async function afk(ctx: Contexto): Promise<void> {
    const motivo = ctx.args.join(' ').slice(0, 100) || 'sin motivo';
    const yo = ctx.remitente, desde = Date.now();
    cambiarU(ctx.db, yo, (u) => { u.afk = { motivo, t: desde }; });
    ctx.escuchar('afk:' + yo, 24 * HORA, async (r) => {
        if (r.remitente === yo) {
            ctx.dejarDeEscuchar('afk:' + yo);
            cambiarU(ctx.db, yo, (u) => { u.afk = null; });
            await r.responder(`👋 ${arroba(yo)} volvió después de *${tiempo(Date.now() - desde)}*.`, [yo]);
            return false; // el mensaje sigue disponible para otros juegos
        }
        if (r.menciones.includes(yo)) { await r.responder(`💤 ${arroba(yo)} está AFK: _${motivo}_ (hace ${tiempo(Date.now() - desde)})`, [yo]); return false; }
        return false;
    });
    await ctx.responder(`💤 ${arroba(yo)} ahora está AFK: _${motivo}_`, [yo]);
}

// ── Ship ──────────────────────────────────────────────────────
async function ship(ctx: Contexto): Promise<void> {
    const [a, b] = ctx.menciones.length >= 2 ? ctx.menciones : [ctx.remitente, ctx.menciones[0] ?? ctx.citado?.remitente];
    if (!a || !b) return ctx.responder('💘 Uso: *#ship @usuario* o *#ship @a @b*');
    let h = 0;
    for (const c of [a, b].sort().join('')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const p = h % 101;
    const frase = p > 85 ? '💍 ¡Almas gemelas!' : p > 65 ? '😍 Hay mucha química.' : p > 40 ? '🙂 Podría funcionar.' : p > 20 ? '😬 Mejor como amigos.' : '💀 Ni lo intenten.';
    await ctx.responder(`💘 ${arroba(a)} + ${arroba(b)}\n${'❤️'.repeat(Math.round(p / 10))}${'🤍'.repeat(10 - Math.round(p / 10))} *${p} %*\n${frase}`, [a, b]);
}
