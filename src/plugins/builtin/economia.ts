// Economía y perfil: saldo, trabajos, recompensas, banco, tienda, mercado, bolsa, negocios, mascota…
// El dinero vive en usuarios.monedas (nunca negativo). Lo demás en el registro JSON del usuario.

import type { Contexto } from '../runtime.ts';
import {
    dinero, azar, elegir, prob, arroba, tiempo, HORA, DIA, MIN, semanaActual,
    leerU, cambiarU, saldo, cobrar, pagar, verSaldo, esperar, objetivo, cantidad, anotar, nombreDe, Partidas,
    type DatosUsuario, type Item, responderConGif, conAnimaciones } from '../lib/comun.ts';

const DIARIO = 30_000;
const MAX_BANCO = Number.MAX_VALUE; // sin límite: cabe todo lo que se deposite (∞ si se pasa)

export const TIENDA: Record<string, { precio: number; emoji: string; desc: string }> = {
    escudo: { precio: 15_000, emoji: '🛡️', desc: 'Te protege de #hackear y #secuestrar por 24 h.' },
    trebol: { precio: 8_000, emoji: '🍀', desc: 'Doble ganancia en tu próximo #work o #crime.' },
    anillo: { precio: 50_000, emoji: '💍', desc: 'Necesario para #casar.' },
    pocion: { precio: 5_000, emoji: '🧪', desc: 'Cura 50 de vida en la #mazmorra.' },
    piedra: { precio: 20_000, emoji: '🪨', desc: 'Piedra eterna: un Pokémon con ella no evoluciona.' },
    caña: { precio: 10_000, emoji: '🎣', desc: '+50 % en #pesca.' },
    pico: { precio: 10_000, emoji: '⛏️', desc: '+50 % en #minar.' },
};

const NEGOCIOS = [
    { n: 'Puesto de arepas', precio: 50_000, hora: 1_500 },
    { n: 'Tienda de barrio', precio: 200_000, hora: 6_500 },
    { n: 'Panadería', precio: 600_000, hora: 20_000 },
    { n: 'Cafetería anime', precio: 1_500_000, hora: 52_000 },
    { n: 'Gimnasio Pokémon', precio: 5_000_000, hora: 180_000 },
    { n: 'Torre de Aincrad', precio: 20_000_000, hora: 750_000 },
];

export const RANGOS = [
    { n: 'Sin rango', precio: 0, e: '' },
    { n: 'Aventurero', precio: 100_000, e: '🥉' },
    { n: 'Caballero', precio: 500_000, e: '🥈' },
    { n: 'Comandante', precio: 2_000_000, e: '🥇' },
    { n: 'Héroe', precio: 10_000_000, e: '💎' },
    { n: 'Leyenda de Aincrad', precio: 50_000_000, e: '👑' },
];

const ACCIONES: Record<string, { n: string; base: number }> = {
    ASN: { n: 'Asuna Corp', base: 1_000 }, PKM: { n: 'Pokémon Ltd', base: 2_500 }, DBZ: { n: 'Capsule Corp', base: 5_000 },
    WFU: { n: 'Waifu Inc', base: 800 }, SAO: { n: 'Argus SAO', base: 12_000 },
};

/** Precio de una acción en una hora dada: sube y baja cada hora, igual para todos. */
export function precioAccion(cod: string, t = Date.now()): number {
    const a = ACCIONES[cod]!;
    const h = Math.floor(t / HORA);
    let x = 0;
    for (const c of cod) x = (x * 31 + c.charCodeAt(0)) >>> 0;
    const ruido = Math.sin(h * 12.9898 + x) * 43758.5453;
    const f = 1 + 0.35 * Math.sin(h / 9 + x) + 0.15 * (ruido - Math.floor(ruido) - 0.5);
    return Math.max(10, Math.round(a.base * f));
}

const MISIONES = [
    { id: 'work', txt: 'Trabaja 5 veces (#work, #pesca, #minar…)', meta: 5 },
    { id: 'crime', txt: 'Comete 2 crímenes (#crime)', meta: 2 },
    { id: 'apuesta', txt: 'Juega 3 veces en el casino', meta: 3 },
    { id: 'pokemon', txt: 'Atrapa 2 Pokémon (#pokemon)', meta: 2 },
    { id: 'waifu', txt: 'Reclama 1 waifu (#reclamar)', meta: 1 },
    { id: 'juego', txt: 'Gana 1 juego de grupo', meta: 1 },
    { id: 'gif', txt: 'Usa 3 interacciones (#abrazar…)', meta: 3 },
];

const lluvias = new Partidas<{ monto: number }>(2_000);

export async function ejecutar(original: Contexto): Promise<void> {
    const ctx = conAnimaciones(original);
    const c = ctx.comando;
    const fn = ({
        balance: balance, bal: balance, saldo: balance, daily: daily, diario: daily,
        setperfil: setperfil, perfil: perfil, top: top, mensajes: mensajes, inactivos: inactivos,
        w: trabajar, work: trabajar, trabajar: trabajar, pesca: trabajar, pescar: trabajar, minar: trabajar,
        cazar: extra, cosechar: extra, aventura: extra, mendigar: extra,
        cofre: recompensa, semanal: recompensa, mensual: recompensa, recompensas: recompensas,
        crime: crimen, crimen: crimen, hackear: hackear, robar: hackear,
        banco: banco, depositar: depositar, dep: depositar, retirar: retirar,
        tienda: tienda, comprar: comprar, inventario: inventario, inv: inventario,
        mercado: mercado, bolsa: bolsa, transferir: transferir, dar: transferir, atrapar: atrapar,
        misiones: misiones, mascota: mascota, temporada: temporada, canjear: canjear,
        negocio: negocio, negocios: negocio, rangos: rangos, comprarrango: comprarrango, wrapped: wrapped,
    } as Record<string, (ctx: Contexto) => Promise<void>>)[c];
    if (!fn) return;
    await fn(ctx);
    if (ctx.esGrupo && c !== 'atrapar' && prob(0.03)) await soltarLluvia(ctx);
}

// ── Saldo y diario ─────────────────────────────────────────────
async function balance(ctx: Contexto): Promise<void> {
    const quien = objetivo(ctx) ?? ctx.remitente;
    if (quien === ctx.remitente && ctx.esOwner) return ctx.responder('💰 Tu saldo: *∞* (Owner).');
    const u = leerU(ctx.db, quien);
    const yo = quien === ctx.remitente;
    await ctx.responder(`💰 ${yo ? 'Tu saldo' : 'Saldo de ' + arroba(quien)}: *${dinero(saldo(ctx, quien))}*\n🏦 Banco: *${dinero(u.banco)}*`, yo ? [] : [quien]);
}

async function daily(ctx: Contexto): Promise<void> {
    const r = cambiarU(ctx.db, ctx.remitente, (u) => {
        const falta = (u.esp.daily ?? 0) + DIA - Date.now();
        if (falta > 0 && !ctx.esOwner) return { falta };
        u.racha = Date.now() - u.rachaT < 2 * DIA ? u.racha + 1 : 1;
        u.rachaT = Date.now();
        u.esp.daily = Date.now();
        return { falta: 0, racha: u.racha };
    });
    if (r.falta > 0) return ctx.responder(`⏰ Ya reclamaste tu diario. Vuelve en *${tiempo(r.falta)}*.`);
    const racha = r.racha ?? 1;
    const premio = Math.round(DIARIO * (1 + Math.min(racha - 1, 7) * 0.1));
    const s = pagar(ctx, premio);
    anotar(ctx, 'daily');
    await ctx.responder(`🎁 Reclamaste *${dinero(premio)}*.` + (racha > 1 ? ` 🔥 Racha: *${racha} días*.` : '') + (ctx.esOwner ? '' : ` Saldo: *${dinero(s)}*`));
}

// ── Perfil ─────────────────────────────────────────────────────
const CAMPOS: [string, string][] = [['nombre', '¿Cómo te llamas?'], ['edad', '¿Cuántos años tienes?'], ['pais', '¿De qué país eres?'], ['gustos', '¿Qué te gusta? (anime, juegos…)'], ['descripcion', 'Escribe una frase sobre ti.']];

async function setperfil(ctx: Contexto): Promise<void> {
    const [campo, ...resto] = ctx.args;
    if (campo && CAMPOS.some(([k]) => k === campo.toLowerCase()) && resto.length) {
        const v = resto.join(' ').slice(0, 80);
        cambiarU(ctx.db, ctx.remitente, (u) => { u.perfil[campo.toLowerCase()] = v; });
        return ctx.responder(`✅ Guardé tu *${campo}*: ${v}`);
    }
    let i = 0;
    const clave = 'perfil:' + ctx.remitente;
    const yo = ctx.remitente;
    ctx.escuchar(clave, 5 * MIN, async (r) => {
        if (r.remitente !== yo) return false;
        const v = r.texto.slice(0, 80);
        cambiarU(ctx.db, yo, (u) => { u.perfil[CAMPOS[i]![0]] = v; });
        i++;
        if (i >= CAMPOS.length) { ctx.dejarDeEscuchar(clave); await r.responder('✅ ¡Perfil listo! Míralo con *#perfil*.'); return true; }
        await r.responder(`📝 ${CAMPOS[i]![1]}`);
        return true;
    });
    await ctx.responder(`📝 Vamos a crear tu perfil (responde sin #).\n${CAMPOS[0]![1]}\n\n_O cambia uno: #setperfil edad 20_`);
}

export function nivelDe(mensajes: number): number {
    return Math.floor(Math.sqrt(mensajes / 10)) + 1;
}

async function perfil(ctx: Contexto): Promise<void> {
    const quien = objetivo(ctx) ?? ctx.remitente;
    const u = leerU(ctx.db, quien);
    const reg = ctx.db.usuario(quien);
    const act = ctx.esGrupo ? ctx.db.actividadDe(ctx.chat, quien) : undefined;
    const rango = RANGOS[u.rango]!;
    const p = u.perfil;
    const lineas = [
        `👤 *Perfil de ${p.nombre || reg?.nombre || arroba(quien)}* ${rango.e}`,
        p.edad && `🎂 Edad: ${p.edad}`, p.pais && `🌎 País: ${p.pais}`, p.gustos && `💖 Gustos: ${p.gustos}`, p.descripcion && `💬 ${p.descripcion}`,
        '',
        `💰 Dinero: *${quien === ctx.remitente && ctx.esOwner ? '∞' : dinero(reg?.monedas ?? 0)}*  🏦 Banco: *${dinero(u.banco)}*`,
        rango.precio ? `🎖️ Rango: *${rango.n}*` : '',
        act ? `📈 Nivel: *${nivelDe(act.mensajes)}* (${act.mensajes.toLocaleString('es-CO')} mensajes)` : '',
        `🐾 Pokémon: *${u.pokemon.length}*  🌸 Waifus: *${u.waifus.length}*  🐉 Guerreros: *${u.guerreros.length}*`,
        u.pareja ? `💍 Casado/a con ${arroba(u.pareja)}` : '', u.bff ? `🤝 BFF: ${arroba(u.bff)}` : '',
        u.racha > 1 ? `🔥 Racha diaria: ${u.racha}` : '',
        u.logros.length ? `🏅 Logros: ${u.logros.length}` : '',
    ].filter(Boolean);
    await ctx.responder(lineas.join('\n'), [quien, u.pareja, u.bff].filter(Boolean));
}

// ── Rankings ──────────────────────────────────────────────────
async function top(ctx: Contexto): Promise<void> {
    const miembros = ctx.esGrupo ? await ctx.participantes() : [];
    const lista = ctx.db.masRicos(miembros.length ? miembros : [ctx.remitente], 10);
    if (!lista.length) return ctx.responder('📊 Todavía nadie tiene monedas aquí. ¡Usa *#daily*!');
    const med = ['🥇', '🥈', '🥉'];
    if (ctx.args[0] === 'tabla') {
        const filas = lista.map((u, i) => `| ${i + 1} | ${(u.nombre || arroba(u.jid)).slice(0, 14).padEnd(14)} | ${dinero(u.monedas).padStart(14)} |`);
        return ctx.responder('```\n| # | Usuario        |         Dinero |\n|---|----------------|----------------|\n' + filas.join('\n') + '\n```');
    }
    await ctx.responder('🏆 *Los más ricos del grupo*\n\n' + lista.map((u, i) => `${med[i] ?? `${i + 1}.`} ${arroba(u.jid)} — *${dinero(u.monedas)}*`).join('\n'), lista.map((u) => u.jid));
}

async function mensajes(ctx: Contexto): Promise<void> {
    if (!ctx.esGrupo) return ctx.responder('👥 Esto funciona en grupos.');
    const quien = objetivo(ctx);
    if (quien) {
        const a = ctx.db.actividadDe(ctx.chat, quien);
        return ctx.responder(`💬 ${arroba(quien)} lleva *${(a?.mensajes ?? 0).toLocaleString('es-CO')}* mensajes en este grupo.`, [quien]);
    }
    const lista = ctx.db.actividad(ctx.chat, 'mensajes', 10);
    if (!lista.length) return ctx.responder('💬 Aún no tengo mensajes contados aquí (se cuentan desde que llegué).');
    await ctx.responder('💬 *Los que más escriben*\n\n' + lista.map((a, i) => `${i + 1}. ${arroba(a.jid)} — *${a.mensajes.toLocaleString('es-CO')}*`).join('\n'), lista.map((a) => a.jid));
}

async function inactivos(ctx: Contexto): Promise<void> {
    if (!ctx.esGrupo) return ctx.responder('👥 Esto funciona en grupos.');
    const dias = Math.min(365, Math.max(1, Number(ctx.args[0]) || 7));
    const miembros = await ctx.participantes();
    const limite = Date.now() - dias * DIA;
    const lista = miembros.map((j) => ({ j, a: ctx.db.actividadDe(ctx.chat, j) })).filter((x) => !x.a || x.a.ultimo < limite)
        .sort((x, y) => (x.a?.ultimo ?? 0) - (y.a?.ultimo ?? 0)).slice(0, 30);
    if (!lista.length) return ctx.responder(`✅ Todos han escrito en los últimos ${dias} días.`);
    await ctx.responder(`😴 *Inactivos (${dias}+ días)*\n\n` + lista.map((x) => `• ${arroba(x.j)} — ${x.a ? 'hace ' + tiempo(Date.now() - x.a.ultimo) : 'nunca (desde que llegué)'}`).join('\n'), lista.map((x) => x.j));
}

// ── Trabajos ──────────────────────────────────────────────────
const TRABAJOS: Record<string, { espera: number; min: number; max: number; textos: string[]; herramienta?: string }> = {
    work: { espera: MIN, min: 800, max: 3_500, textos: ['Atendiste la cafetería de Agil', 'Programaste un bot', 'Repartiste pizzas en moto', 'Cuidaste los Pokémon del profesor Oak', 'Limpiaste el castillo de Aincrad', 'Hiciste de extra en un anime'] },
    pesca: { espera: MIN, min: 600, max: 4_000, herramienta: 'caña', textos: ['Pescaste un salmón gigante 🐟', 'Sacaste un Magikarp dorado ✨', 'Atrapaste un pulpo 🐙', 'Pescaste una bota vieja… y adentro había monedas 👢'] },
    minar: { espera: MIN, min: 700, max: 4_200, herramienta: 'pico', textos: ['Encontraste oro ⛏️', 'Sacaste diamantes 💎', 'Hallaste cristales de mana 🔮', 'Minaste hierro y lo vendiste'] },
    cazar: { espera: 5 * MIN, min: 3_000, max: 12_000, textos: ['Cazaste un jabalí de Aincrad 🐗', 'Derrotaste un lobo plateado 🐺', 'Atrapaste un dragón bebé 🐉'] },
    cosechar: { espera: 5 * MIN, min: 2_500, max: 10_000, textos: ['Cosechaste fresas 🍓', 'Recogiste café de primera ☕', 'Tu cosecha de maíz fue enorme 🌽'] },
    aventura: { espera: 10 * MIN, min: 6_000, max: 25_000, textos: ['Exploraste una mazmorra y hallaste un cofre 🗝️', 'Ayudaste a un pueblo y te premiaron 🏘️', 'Encontraste un tesoro pirata 🏴‍☠️'] },
    mendigar: { espera: 2 * MIN, min: 50, max: 1_500, textos: ['Un señor te dio unas monedas 🪙', 'Kirito te regaló algo de cambio', 'Te dieron lo del bus 🚌'] },
};

async function trabajar(ctx: Contexto): Promise<void> {
    const tipo = ctx.comando === 'pesca' || ctx.comando === 'pescar' ? 'pesca' : ctx.comando === 'minar' ? 'minar' : 'work';
    await hacerTrabajo(ctx, tipo, 'work');
}

async function extra(ctx: Contexto): Promise<void> {
    await hacerTrabajo(ctx, ctx.comando, ctx.comando === 'mendigar' ? '' : 'work');
}

async function hacerTrabajo(ctx: Contexto, tipo: string, mision: string): Promise<void> {
    const t = TRABAJOS[tipo]!;
    const falta = esperar(ctx, tipo, t.espera);
    if (falta) return ctx.responder(`⏳ Descansa un poco. Vuelve en *${tiempo(falta)}*.`);
    let monto = azar(t.min, t.max);
    const bono = cambiarU(ctx.db, ctx.remitente, (u) => {
        let b = '';
        if (t.herramienta && u.inv[t.herramienta]) { monto = Math.round(monto * 1.5); b += ` (${TIENDA[t.herramienta]!.emoji} +50 %)`; }
        if (u.inv.trebol && tipo === 'work') { u.inv.trebol--; monto *= 2; b += ' (🍀 x2)'; }
        return b;
    });
    pagar(ctx, monto);
    if (mision) anotar(ctx, mision);
    await ctx.responder(`💼 ${elegir(t.textos)} y ganaste *${dinero(monto)}*${bono}.\n💰 Saldo: *${verSaldo(ctx)}*`);
}

// ── Recompensas ───────────────────────────────────────────────
const RECOMPENSAS: Record<string, { espera: number; min: number; max: number; emoji: string }> = {
    cofre: { espera: DIA, min: 5_000, max: 20_000, emoji: '🧰' },
    semanal: { espera: 7 * DIA, min: 100_000, max: 100_000, emoji: '🎁' },
    mensual: { espera: 30 * DIA, min: 500_000, max: 500_000, emoji: '💎' },
};

async function recompensa(ctx: Contexto): Promise<void> {
    const r = RECOMPENSAS[ctx.comando]!;
    const falta = esperar(ctx, ctx.comando, r.espera);
    if (falta) return ctx.responder(`⏰ Tu ${ctx.comando} estará listo en *${tiempo(falta)}*.`);
    const m = azar(r.min, r.max);
    pagar(ctx, m);
    await ctx.responder(`${r.emoji} ¡Abriste tu *${ctx.comando}* y ganaste *${dinero(m)}*!\n💰 Saldo: *${verSaldo(ctx)}*`);
}

async function recompensas(ctx: Contexto): Promise<void> {
    const u = leerU(ctx.db, ctx.remitente);
    const lista: [string, number][] = [['daily', DIA], ['cofre', DIA], ['semanal', 7 * DIA], ['mensual', 30 * DIA], ['work', MIN], ['pesca', MIN], ['minar', MIN],
        ['crime', 2 * MIN], ['hackear', 5 * MIN], ['cazar', 5 * MIN], ['cosechar', 5 * MIN], ['aventura', 10 * MIN], ['mendigar', 2 * MIN]];
    const filas = lista.map(([k, ms]) => { const f = (u.esp[k] ?? 0) + ms - Date.now(); return `${f > 0 ? '⏳' : '✅'} *#${k}* — ${f > 0 ? tiempo(f) : 'listo'}`; });
    await ctx.responder('⏰ *Tus recompensas*\n\n' + filas.join('\n'));
}

// ── Crimen y robo ─────────────────────────────────────────────
async function crimen(ctx: Contexto): Promise<void> {
    const falta = esperar(ctx, 'crime', 2 * MIN);
    if (falta) return ctx.responder(`🚔 La policía te vigila. Espera *${tiempo(falta)}*.`);
    anotar(ctx, 'crime');
    if (prob(0.55)) {
        let m = azar(5_000, 25_000);
        const trebol = cambiarU(ctx.db, ctx.remitente, (u) => { if (u.inv.trebol) { u.inv.trebol--; return true; } return false; });
        if (trebol) m *= 2;
        pagar(ctx, m);
        return responderConGif(ctx, 'run', `🦹 ${elegir(['Robaste un banco', 'Asaltaste un camión de valores', 'Vendiste cartas Pokémon falsas', 'Hackeaste un cajero'])} y ganaste *${dinero(m)}*${trebol ? ' (🍀 x2)' : ''}.`);
    }
    const multa = Math.min(azar(2_000, 10_000), saldo(ctx));
    cobrar(ctx, multa);
    await responderConGif(ctx, 'cry', `🚓 ¡Te atraparon! Pagaste una multa de *${dinero(multa)}*.`);
}

async function hackear(ctx: Contexto): Promise<void> {
    const v = objetivo(ctx);
    if (!v || v === ctx.remitente) return ctx.responder('💻 Menciona a quién hackear: *#hackear @usuario*');
    const falta = esperar(ctx, 'hackear', 5 * MIN);
    if (falta) return ctx.responder(`💻 Tu equipo se está enfriando. Espera *${tiempo(falta)}*.`);
    const dv = leerU(ctx.db, v);
    if (dv.inv.escudoHasta && dv.inv.escudoHasta > Date.now()) return ctx.responder(`🛡️ ${arroba(v)} tiene un escudo activo. No pudiste entrar.`, [v]);
    const suyo = saldo(ctx, v);
    if (suyo < 1_000) return ctx.responder(`😅 ${arroba(v)} está pelado. No vale la pena.`, [v]);
    if (prob(0.4)) {
        const m = Math.floor(suyo * azar(5, 15) / 100);
        if (!cobrar(ctx, m, v)) return ctx.responder('💻 Falló la transferencia.');
        pagar(ctx, m);
        return responderConGif(ctx, 'smug', `💻 Hackeaste a ${arroba(v)} y le robaste *${dinero(m)}* 😈`, [v]);
    }
    const multa = Math.min(azar(3_000, 12_000), saldo(ctx));
    cobrar(ctx, multa);
    await ctx.responder(`🚨 ${arroba(v)} te detectó. Perdiste *${dinero(multa)}*.`, [v]);
}

// ── Banco ─────────────────────────────────────────────────────
function interes(u: DatosUsuario): number {
    const dias = (Date.now() - u.bancoT) / DIA;
    if (dias < 1 / 24 || u.banco <= 0) return 0;
    const nuevo = Math.min(MAX_BANCO, Math.floor(u.banco * Math.pow(1.02, Math.min(dias, 30))));
    const g = nuevo - u.banco;
    u.banco = nuevo;
    u.bancoT = Date.now();
    return g;
}

async function banco(ctx: Contexto): Promise<void> {
    const r = cambiarU(ctx.db, ctx.remitente, (u) => ({ g: interes(u), b: u.banco }));
    await ctx.responder(`🏦 *Banco de Aincrad*\n\nGuardado: *${dinero(r.b)}*${r.g ? `\n📈 Intereses nuevos: *${dinero(r.g)}*` : ''}\nEn mano: *${verSaldo(ctx)}*\n\n_Gana 2 % al día y nadie te lo roba._\n#depositar [cantidad|todo] · #retirar [cantidad|todo]`);
}

async function depositar(ctx: Contexto): Promise<void> {
    // El Owner (dinero infinito) también puede depositar: "todo" = ∞
    const n = cantidad(ctx.args[0], ctx.esOwner ? Number.MAX_VALUE : saldo(ctx));
    if (!n) return ctx.responder('🏦 Uso: *#depositar 5000* o *#depositar todo*');
    if (!ctx.esOwner && !cobrar(ctx, n)) return ctx.responder(`💸 No tienes ${dinero(n)}. Tienes *${verSaldo(ctx)}*.`);
    const b = cambiarU(ctx.db, ctx.remitente, (u) => { interes(u); u.banco = Math.min(MAX_BANCO, u.banco + n); return u.banco; });
    await ctx.responder(`🏦 Depositaste *${dinero(n)}*. En el banco: *${dinero(b)}*`);
}

async function retirar(ctx: Contexto): Promise<void> {
    const r = cambiarU(ctx.db, ctx.remitente, (u) => {
        interes(u);
        const n = cantidad(ctx.args[0], u.banco);
        if (!n || n > u.banco) return { ok: false, b: u.banco, n: 0 };
        u.banco -= n;
        return { ok: true, b: u.banco, n };
    });
    if (!r.ok) return ctx.responder(`🏦 Uso: *#retirar 5000* o *#retirar todo*. En el banco tienes *${dinero(r.b)}*.`);
    pagar(ctx, r.n);
    await ctx.responder(`🏦 Retiraste *${dinero(r.n)}*. Quedan en el banco: *${dinero(r.b)}*`);
}

// ── Tienda ────────────────────────────────────────────────────
async function tienda(ctx: Contexto): Promise<void> {
    const l = Object.entries(TIENDA).map(([k, t]) => `${t.emoji} *${k}* — ${dinero(t.precio)}\n   _${t.desc}_`);
    await ctx.responder('🛒 *Tienda*\n\n' + l.join('\n') + '\n\nCompra con *#comprar [objeto] [cantidad]*');
}

async function comprar(ctx: Contexto): Promise<void> {
    const k = (ctx.args[0] ?? '').toLowerCase().replace('trébol', 'trebol').replace('poción', 'pocion').replace('cana', 'caña');
    const t = TIENDA[k];
    if (!t) return ctx.responder('🛒 ¿Qué quieres? Mira la *#tienda*. Ej: *#comprar escudo*');
    const cant = Math.min(100, cantidad(ctx.args[1]) ?? 1);
    if (!cobrar(ctx, t.precio * cant)) return ctx.responder(`💸 Te falta dinero: cuesta *${dinero(t.precio * cant)}*.`);
    cambiarU(ctx.db, ctx.remitente, (u) => {
        if (k === 'escudo') u.inv.escudoHasta = Math.max(Date.now(), u.inv.escudoHasta ?? 0) + 24 * HORA * cant;
        else u.inv[k] = (u.inv[k] ?? 0) + cant;
        if (k === 'escudo') u.protegidoHasta = u.inv.escudoHasta!;
    });
    await ctx.responder(`✅ Compraste ${cant}× ${t.emoji} *${k}*.`);
}

async function inventario(ctx: Contexto): Promise<void> {
    const u = leerU(ctx.db, ctx.remitente);
    const l = Object.entries(u.inv).filter(([k, n]) => TIENDA[k] && n > 0).map(([k, n]) => `${TIENDA[k]!.emoji} ${k} ×${n}`);
    if (u.inv.escudoHasta && u.inv.escudoHasta > Date.now()) l.push(`🛡️ Escudo activo: ${tiempo(u.inv.escudoHasta - Date.now())}`);
    const acc = Object.entries(u.acciones).filter(([, n]) => n > 0).map(([k, n]) => `📈 ${k} ×${n}`);
    await ctx.responder('🎒 *Inventario*\n\n' + ([...l, ...acc].join('\n') || '_Vacío. Pasa por la #tienda._'));
}

// ── Mercado entre usuarios ────────────────────────────────────
interface Anuncio { vendedor: string; tipo: 'pokemon' | 'waifus' | 'guerreros' | 'objeto'; item: Item | string; precio: number; t: number }
const TIPOS_MERCADO: Record<string, Anuncio['tipo']> = { pokemon: 'pokemon', poke: 'pokemon', waifu: 'waifus', waifus: 'waifus', guerrero: 'guerreros', dbz: 'guerreros', objeto: 'objeto' };

async function mercado(ctx: Contexto): Promise<void> {
    const [sub, a1, a2, a3] = ctx.args.map((x) => x.toLowerCase());
    if (sub === 'vender') {
        const tipo = TIPOS_MERCADO[a1 ?? ''];
        const precio = cantidad(tipo === 'objeto' ? a3 : a3) ?? cantidad(a3);
        if (!tipo || !a2 || !precio) return ctx.responder('🏪 Uso: *#mercado vender pokemon 3 50000* (tipo, número, precio)\nTipos: pokemon, waifu, guerrero, objeto (ej: *#mercado vender objeto escudo 20000*)');
        const r = cambiarU(ctx.db, ctx.remitente, (u): Item | string | null => {
            if (tipo === 'objeto') { if (!TIENDA[a2] || !(u.inv[a2]! > 0)) return null; u.inv[a2]!--; return a2; }
            const i = Number(a2) - 1;
            const col = u[tipo];
            if (!col[i]) return null;
            return col.splice(i, 1)[0]!;
        });
        if (!r) return ctx.responder('🏪 No tienes eso para vender.');
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        ctx.db.guardarDato('mercado', id, { vendedor: ctx.remitente, tipo, item: r, precio, t: Date.now() } satisfies Anuncio);
        return ctx.responder(`🏪 Publicado *${typeof r === 'string' ? r : r.n}* por *${dinero(precio)}*.`);
    }
    const lista = ctx.db.datosDe<Anuncio>('mercado').sort((x, y) => y.valor.t - x.valor.t).slice(0, 30);
    if (sub === 'comprar' || sub === 'retirar') {
        const a = lista[Number(a1) - 1];
        if (!a) return ctx.responder('🏪 Ese número no está en el *#mercado*.');
        const an = a.valor;
        const mio = an.vendedor === ctx.remitente;
        if (sub === 'retirar' && !mio) return ctx.responder('🏪 Solo puedes retirar tus anuncios.');
        if (sub === 'comprar' && mio) return ctx.responder('🏪 Es tu propio anuncio. Usa *#mercado retirar N*.');
        if (!mio && !cobrar(ctx, an.precio)) return ctx.responder(`💸 Cuesta *${dinero(an.precio)}*.`);
        ctx.db.borrarDato('mercado', a.clave);
        cambiarU(ctx.db, ctx.remitente, (u) => {
            if (an.tipo === 'objeto') u.inv[an.item as string] = (u.inv[an.item as string] ?? 0) + 1;
            else u[an.tipo].push(an.item as Item);
        });
        if (mio) return ctx.responder('🏪 Anuncio retirado y devuelto a tu colección.');
        const neto = Math.floor(an.precio * 0.95);
        ctx.db.tocarUsuario(an.vendedor, '');
        ctx.db.sumarMonedas(an.vendedor, neto);
        const nombre = typeof an.item === 'string' ? an.item : an.item.n;
        return ctx.responder(`🧾 *Recibo*\nCompraste *${nombre}* a ${arroba(an.vendedor)} por *${dinero(an.precio)}*.\nEl vendedor recibe ${dinero(neto)} (5 % de comisión).`, [an.vendedor]);
    }
    if (!lista.length) return ctx.responder('🏪 El mercado está vacío. Vende con *#mercado vender pokemon 1 50000*');
    const em = { pokemon: '🐾', waifus: '🌸', guerreros: '🐉', objeto: '🎒' };
    await ctx.responder('🏪 *Mercado*\n\n' + lista.map((a, i) => `${i + 1}. ${em[a.valor.tipo]} *${typeof a.valor.item === 'string' ? a.valor.item : a.valor.item.n}* — ${dinero(a.valor.precio)} (${arroba(a.valor.vendedor)})`).join('\n')
        + '\n\n*#mercado comprar N* · *#mercado vender …* · *#mercado retirar N*', lista.map((a) => a.valor.vendedor));
}

// ── Bolsa ─────────────────────────────────────────────────────
async function bolsa(ctx: Contexto): Promise<void> {
    const [sub, codRaw, cantRaw] = ctx.args;
    const cod = (codRaw ?? '').toUpperCase();
    if ((sub === 'comprar' || sub === 'vender') && ACCIONES[cod]) {
        const n = Math.min(100_000, cantidad(cantRaw) ?? 1);
        const p = precioAccion(cod);
        if (sub === 'comprar') {
            if (!cobrar(ctx, p * n)) return ctx.responder(`💸 ${n} acciones de ${cod} cuestan *${dinero(p * n)}*.`);
            cambiarU(ctx.db, ctx.remitente, (u) => { u.acciones[cod] = (u.acciones[cod] ?? 0) + n; });
            return ctx.responder(`📈 Compraste *${n}* acciones de *${cod}* a ${dinero(p)} c/u.`);
        }
        const ok = cambiarU(ctx.db, ctx.remitente, (u) => { if ((u.acciones[cod] ?? 0) < n) return false; u.acciones[cod]! -= n; return true; });
        if (!ok) return ctx.responder(`📉 No tienes ${n} acciones de ${cod}.`);
        pagar(ctx, p * n);
        return ctx.responder(`📉 Vendiste *${n}* acciones de *${cod}* por *${dinero(p * n)}*.`);
    }
    const u = leerU(ctx.db, ctx.remitente);
    const filas = Object.entries(ACCIONES).map(([k, a]) => {
        const p = precioAccion(k), antes = precioAccion(k, Date.now() - HORA);
        const d = ((p - antes) / antes) * 100;
        return `${d >= 0 ? '🟢' : '🔴'} *${k}* ${a.n} — ${dinero(p)} (${d >= 0 ? '+' : ''}${d.toFixed(1)} %)${u.acciones[k] ? ` · tienes ${u.acciones[k]}` : ''}`;
    });
    await ctx.responder('📊 *Bolsa de Aincrad* (cambia cada hora)\n\n' + filas.join('\n') + '\n\n*#bolsa comprar ASN 10* · *#bolsa vender ASN 10*');
}

// ── Transferir y lluvia ───────────────────────────────────────
async function transferir(ctx: Contexto): Promise<void> {
    const v = objetivo(ctx);
    const n = cantidad(ctx.args.find((a) => !a.startsWith('@')), saldo(ctx));
    if (!v || !n || v === ctx.remitente) return ctx.responder('💸 Uso: *#transferir @usuario 5000*');
    if (!cobrar(ctx, n)) return ctx.responder(`💸 No te alcanza. Tienes *${verSaldo(ctx)}*.`);
    pagar(ctx, n, v);
    await ctx.responder(`💸 Le pasaste *${dinero(n)}* a ${arroba(v)}.`, [v]);
}

async function soltarLluvia(ctx: Contexto): Promise<void> {
    if (lluvias.get(ctx.chat)) return;
    const monto = azar(2_000, 15_000);
    lluvias.set(ctx.chat, { monto }, 2 * MIN);
    await ctx.enviar({ text: `🌧️💰 *¡LLUVIA DE MONEDAS!* Cayeron *${dinero(monto)}*. El primero en escribir *#atrapar* se las lleva.` });
}

async function atrapar(ctx: Contexto): Promise<void> {
    const l = lluvias.get(ctx.chat);
    if (!l) return ctx.responder('☀️ No hay lluvia de monedas ahora. ¡Atento!');
    lluvias.delete(ctx.chat);
    pagar(ctx, l.monto);
    await ctx.responder(`🤑 ${arroba(ctx.remitente)} atrapó *${dinero(l.monto)}*.`, [ctx.remitente]);
}

// ── Misiones ──────────────────────────────────────────────────
export function misionesDeHoy(dia: number): typeof MISIONES {
    const xs = [...MISIONES];
    let s = dia;
    const out: typeof MISIONES = [];
    while (out.length < 3) { s = (s * 1103515245 + 12345) & 0x7fffffff; out.push(xs.splice(s % xs.length, 1)[0]!); }
    return out;
}

async function misiones(ctx: Contexto): Promise<void> {
    const dia = Math.floor((Date.now() - 5 * HORA) / DIA);
    const hoy = misionesDeHoy(dia);
    const r = cambiarU(ctx.db, ctx.remitente, (u) => {
        if (u.misiones.dia !== dia) u.misiones = { dia, hechas: {}, cobradas: [] };
        let pago = 0;
        for (const m of hoy) if ((u.misiones.hechas[m.id] ?? 0) >= m.meta && !u.misiones.cobradas.includes(m.id)) { u.misiones.cobradas.push(m.id); pago += 10_000; }
        const todas = hoy.every((m) => u.misiones.cobradas.includes(m.id));
        if (todas && !u.misiones.cobradas.includes('bono')) { u.misiones.cobradas.push('bono'); pago += 20_000; }
        return { pago, hechas: { ...u.misiones.hechas }, cobradas: [...u.misiones.cobradas] };
    });
    if (r.pago) pagar(ctx, r.pago);
    const filas = hoy.map((m) => { const n = Math.min(m.meta, r.hechas[m.id] ?? 0); return `${n >= m.meta ? '✅' : '⬜'} ${m.txt} (${n}/${m.meta})`; });
    await ctx.responder('🎯 *Misiones de hoy* ($10.000 c/u, bono $20.000 por las 3)\n\n' + filas.join('\n') + (r.pago ? `\n\n💰 Cobraste *${dinero(r.pago)}*` : ''));
}

// ── Mascota ───────────────────────────────────────────────────
const MASCOTAS = ['🐶 perro', '🐱 gato', '🐰 conejo', '🦊 zorro', '🐉 dragón', '🐧 pingüino'];

function envejecer(m: NonNullable<DatosUsuario['mascota']>): void {
    const h = (Date.now() - m.t) / HORA;
    m.hambre = Math.max(0, m.hambre - h * 4);
    m.feliz = Math.max(0, m.feliz - h * 3);
    m.limpio = Math.max(0, m.limpio - h * 2);
    m.t = Date.now();
}

async function mascota(ctx: Contexto): Promise<void> {
    const sub = (ctx.args[0] ?? '').toLowerCase();
    const r = cambiarU(ctx.db, ctx.remitente, (u) => {
        if (sub === 'adoptar') {
            if (u.mascota) return '🐾 Ya tienes una mascota.';
            return 'ADOPTAR';
        }
        const m = u.mascota;
        if (!m) return '🐾 No tienes mascota. Adopta una con *#mascota adoptar [nombre]* ($10.000).';
        envejecer(m);
        if (m.hambre <= 0 || m.feliz <= 0 || m.limpio <= 0) { u.mascota = null; return `😢 *${m.nombre}* se escapó porque no la cuidaste…`; }
        if (sub === 'alimentar') { m.hambre = Math.min(100, m.hambre + 35); return `🍖 *${m.nombre}* comió feliz.`; }
        if (sub === 'jugar') { m.feliz = Math.min(100, m.feliz + 30); return `🎾 Jugaste con *${m.nombre}*.`; }
        if (sub === 'bañar' || sub === 'banar') { m.limpio = 100; return `🛁 *${m.nombre}* quedó limpiecita.`; }
        const barra = (n: number) => '▰'.repeat(Math.round(n / 10)) + '▱'.repeat(10 - Math.round(n / 10));
        return `${m.tipo.split(' ')[0]} *${m.nombre}*\n🍖 Hambre ${barra(m.hambre)}\n😊 Felicidad ${barra(m.feliz)}\n🛁 Limpieza ${barra(m.limpio)}\n\n#mascota alimentar · jugar · bañar`;
    });
    if (r !== 'ADOPTAR') return ctx.responder(r);
    if (!cobrar(ctx, 10_000)) return ctx.responder('💸 Adoptar cuesta *$10.000*.');
    const tipo = elegir(MASCOTAS);
    const nombre = ctx.args.slice(1).join(' ').slice(0, 20) || 'Pelusa';
    cambiarU(ctx.db, ctx.remitente, (u) => { u.mascota = { nombre, tipo, hambre: 100, feliz: 100, limpio: 100, t: Date.now() }; });
    await ctx.responder(`🎉 Adoptaste un ${tipo}: *${nombre}*. Cuídalo o se escapa.`);
}

// ── Temporada semanal ─────────────────────────────────────────
export const PREMIOS_TEMPORADA = [100_000, 50_000, 25_000];

async function temporada(ctx: Contexto): Promise<void> {
    if (!ctx.esGrupo) return ctx.responder('👥 La temporada es por grupo.');
    const top3 = ctx.db.actividad(ctx.chat, 'semana', 3, semanaActual());
    const prev = ctx.db.dato<{ semana: number; ganadores?: string[] }>('temporada', ctx.chat, { semana: 0 });
    const med = ['🥇', '🥈', '🥉'];
    const lineas = top3.map((a, i) => `${med[i]} ${arroba(a.jid)} — ${a.semana} mensajes · premio ${dinero(PREMIOS_TEMPORADA[i]!)}`);
    const faltan = (semanaActual() + 1) * 7 * DIA - 3 * DIA + 5 * HORA - Date.now();
    await ctx.responder(`🏆 *Temporada de la semana*\n\n${lineas.join('\n') || '_Nadie ha escrito esta semana._'}\n\n⏰ Termina en ${tiempo(faltan)} (lunes).`
        + (prev.ganadores?.length ? `\n\nGanadores anteriores: ${prev.ganadores.map(arroba).join(', ')}` : ''), [...top3.map((a) => a.jid), ...(prev.ganadores ?? [])]);
}

// ── Códigos, negocios, rangos, wrapped ────────────────────────
async function canjear(ctx: Contexto): Promise<void> {
    const cod = (ctx.args[0] ?? '').toUpperCase();
    if (!cod) return ctx.responder('🎟️ Uso: *#canjear CODIGO*');
    const r = ctx.db.transaccion(() => {
        const c = ctx.db.dato<{ monto: number; usos: number; quienes: string[] } | null>('codigos', cod, null);
        if (!c) return 'no';
        if (c.quienes.includes(ctx.remitente)) return 'ya';
        if (c.usos <= 0) return 'agotado';
        c.usos--; c.quienes.push(ctx.remitente);
        ctx.db.guardarDato('codigos', cod, c);
        return c.monto;
    });
    if (r === 'no') return ctx.responder('🎟️ Ese código no existe.');
    if (r === 'ya') return ctx.responder('🎟️ Ya canjeaste ese código.');
    if (r === 'agotado') return ctx.responder('🎟️ Ese código ya se agotó.');
    pagar(ctx, r);
    await ctx.responder(`🎉 Canjeaste *${cod}*: +*${dinero(r)}*`);
}

async function negocio(ctx: Contexto): Promise<void> {
    const [sub, nRaw] = ctx.args;
    if (sub === 'comprar') {
        const i = Number(nRaw) - 1, n = NEGOCIOS[i];
        if (!n) return ctx.responder('🏪 Número inválido. Mira *#negocio*.');
        if (!cobrar(ctx, n.precio)) return ctx.responder(`💸 Cuesta *${dinero(n.precio)}*.`);
        cambiarU(ctx.db, ctx.remitente, (u) => { cobrarNegocios(u); u.negocios[i] = (u.negocios[i] ?? 0) + 1; });
        return ctx.responder(`🏪 Compraste *${n.n}*. Cobra lo ganado con *#negocio cobrar*.`);
    }
    if (sub === 'cobrar') {
        const g = cambiarU(ctx.db, ctx.remitente, cobrarNegocios);
        if (!g) return ctx.responder('🏪 Aún no hay ganancias (o no tienes negocios).');
        pagar(ctx, g);
        return ctx.responder(`💰 Tus negocios dejaron *${dinero(g)}*.`);
    }
    const u = leerU(ctx.db, ctx.remitente);
    await ctx.responder('🏪 *Negocios* (pagan cada hora, máx. 24 h acumuladas)\n\n' + NEGOCIOS.map((n, i) => `${i + 1}. *${n.n}* — ${dinero(n.precio)} → ${dinero(n.hora)}/h${u.negocios[i] ? ` · tienes ${u.negocios[i]}` : ''}`).join('\n')
        + '\n\n*#negocio comprar N* · *#negocio cobrar*');
}

function cobrarNegocios(u: DatosUsuario): number {
    const h = Math.min(24, (Date.now() - u.negocioT) / HORA);
    let g = 0;
    for (const [i, n] of Object.entries(u.negocios)) g += (NEGOCIOS[Number(i)]?.hora ?? 0) * n * h;
    u.negocioT = Date.now();
    return Math.floor(g);
}

async function rangos(ctx: Contexto): Promise<void> {
    const u = leerU(ctx.db, ctx.remitente);
    await ctx.responder('🎖️ *Rangos*\n\n' + RANGOS.slice(1).map((r, i) => `${i + 1}. ${r.e} *${r.n}* — ${dinero(r.precio)}${u.rango === i + 1 ? ' ✅' : ''}`).join('\n') + '\n\nCompra con *#comprarrango N*');
}

async function comprarrango(ctx: Contexto): Promise<void> {
    const i = Number(ctx.args[0]);
    const r = RANGOS[i];
    if (!r || i < 1) return ctx.responder('🎖️ Uso: *#comprarrango 1* (mira *#rangos*)');
    const u = leerU(ctx.db, ctx.remitente);
    if (u.rango >= i) return ctx.responder('🎖️ Ya tienes ese rango o uno mejor.');
    if (!cobrar(ctx, r.precio)) return ctx.responder(`💸 Cuesta *${dinero(r.precio)}*.`);
    cambiarU(ctx.db, ctx.remitente, (x) => { x.rango = i; });
    await ctx.responder(`${r.e} ¡Ahora eres *${r.n}*!`);
}

async function wrapped(ctx: Contexto): Promise<void> {
    const u = leerU(ctx.db, ctx.remitente);
    const reg = ctx.db.usuario(ctx.remitente);
    const s = u.stats;
    const desde = reg ? new Date(reg.creado).toLocaleDateString('es-CO') : 'hoy';
    await ctx.responder([
        `🎁 *Tu Asuna Wrapped*, ${ctx.nombre || arroba(ctx.remitente)}`, `_Desde ${desde}_`, '',
        `⌨️ Comandos usados: *${reg?.mensajes ?? 0}*`, `💼 Trabajos: *${s.work ?? 0}* · 🦹 Crímenes: *${s.crime ?? 0}*`,
        `🎰 Apuestas: *${s.apuesta ?? 0}* · 🏆 Juegos ganados: *${s.juego ?? 0}*`, `🐾 Pokémon atrapados: *${s.pokemon ?? 0}* · 🌸 Waifus: *${s.waifu ?? 0}*`,
        `🔥 Mejor racha: *${u.racha}* días`, `💰 Dinero: *${verSaldo(ctx)}* · 🏦 Banco: *${dinero(u.banco)}*`,
    ].join('\n'));
}
