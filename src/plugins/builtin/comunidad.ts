// Clanes (banco propio y guerra semanal) y la Mazmorra de Aincrad (100 pisos).

import type { Contexto } from '../runtime.ts';
import { dinero, azar, elegir, prob, arroba, tiempo, MIN, semanaActual, leerU, cambiarU, cobrar, pagar, cantidad, esperar, anotar } from '../lib/comun.ts';

interface Clan { nombre: string; lider: string; miembros: string[]; banco: number; puntos: number; semana: number; creado: number }
const PREMIO_GUERRA = 50_000;

export async function ejecutar(ctx: Contexto): Promise<void> {
    if (ctx.comando === 'clan') return clan(ctx);
    if (ctx.comando === 'clanes') return clanes(ctx);
    if (ctx.comando === 'mazmorra') return mazmorra(ctx);
}

const claveClan = (n: string) => n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '').slice(0, 20);

/** Guerra semanal: al empezar semana nueva, el clan con más puntos paga ¥50.000 a cada miembro. */
function cerrarGuerra(ctx: Contexto): string | null {
    return ctx.db.transaccion(() => {
        const estado = ctx.db.dato<{ semana: number; ganador?: string }>('clanes', '_guerra', { semana: semanaActual() });
        if (estado.semana === semanaActual()) return estado.ganador ?? null;
        const todos = ctx.db.datosDe<Clan>('clan').map((x) => x.valor).filter((c) => c.semana === estado.semana && c.puntos > 0).sort((a, b) => b.puntos - a.puntos);
        const g = todos[0];
        if (g) for (const m of g.miembros) { ctx.db.tocarUsuario(m, ''); ctx.db.sumarMonedas(m, PREMIO_GUERRA); }
        ctx.db.guardarDato('clanes', '_guerra', { semana: semanaActual(), ganador: g?.nombre });
        return g?.nombre ?? null;
    });
}

async function clan(ctx: Contexto): Promise<void> {
    const [sub = '', ...resto] = ctx.args;
    const s = sub.toLowerCase();
    const u = leerU(ctx.db, ctx.remitente);
    if (s === 'crear') {
        const nombre = resto.join(' ').trim().slice(0, 20), k = claveClan(nombre);
        if (!k) return ctx.responder('🛡️ Uso: *#clan crear [nombre]* (cuesta ¥50.000)');
        if (u.clan) return ctx.responder('🛡️ Ya estás en un clan. Sal con *#clan salir*.');
        if (ctx.db.dato<Clan | null>('clan', k, null)) return ctx.responder('🛡️ Ese nombre ya existe.');
        if (!cobrar(ctx, 50_000)) return ctx.responder('💸 Crear un clan cuesta *¥50.000*.');
        ctx.db.guardarDato('clan', k, { nombre, lider: ctx.remitente, miembros: [ctx.remitente], banco: 0, puntos: 0, semana: semanaActual(), creado: Date.now() } satisfies Clan);
        cambiarU(ctx.db, ctx.remitente, (x) => { x.clan = k; });
        return ctx.responder(`🛡️ Fundaste el clan *${nombre}*. Invita con *#clan unirme ${nombre}*.`);
    }
    if (s === 'unirme') {
        const k = claveClan(resto.join(' '));
        if (u.clan) return ctx.responder('🛡️ Ya estás en un clan.');
        const r = ctx.db.transaccion(() => {
            const c = ctx.db.dato<Clan | null>('clan', k, null);
            if (!c) return null;
            if (c.miembros.length >= 30) return 'lleno';
            c.miembros.push(ctx.remitente);
            ctx.db.guardarDato('clan', k, c);
            return c.nombre;
        });
        if (!r) return ctx.responder('🛡️ Ese clan no existe. Mira *#clanes*.');
        if (r === 'lleno') return ctx.responder('🛡️ El clan está lleno (30).');
        cambiarU(ctx.db, ctx.remitente, (x) => { x.clan = k; });
        return ctx.responder(`🛡️ Te uniste a *${r}*.`);
    }
    if (!u.clan) return ctx.responder('🛡️ No estás en un clan. *#clan crear [nombre]* o *#clan unirme [nombre]* · *#clanes*');
    if (s === 'salir') {
        ctx.db.transaccion(() => {
            const c = ctx.db.dato<Clan | null>('clan', u.clan, null);
            if (c) {
                c.miembros = c.miembros.filter((m) => m !== ctx.remitente);
                if (!c.miembros.length) ctx.db.borrarDato('clan', u.clan);
                else { if (c.lider === ctx.remitente) c.lider = c.miembros[0]!; ctx.db.guardarDato('clan', u.clan, c); }
            }
        });
        cambiarU(ctx.db, ctx.remitente, (x) => { x.clan = ''; });
        return ctx.responder('🛡️ Saliste del clan.');
    }
    if (s === 'depositar') {
        const n = cantidad(resto[0]);
        if (!n) return ctx.responder('🛡️ Uso: *#clan depositar 5000*');
        if (!cobrar(ctx, n)) return ctx.responder('💸 No te alcanza.');
        const b = ctx.db.cambiarDato<Clan | null, number>('clan', u.clan, null, (c) => {
            if (!c) return 0;
            if (c.semana !== semanaActual()) { c.semana = semanaActual(); c.puntos = 0; }
            c.banco += n; c.puntos += Math.floor(n / 100);
            return c.banco;
        });
        return ctx.responder(`🛡️ Depositaste *${dinero(n)}* en el clan (+${Math.floor(n / 100)} puntos de guerra). Banco: *${dinero(b)}*`);
    }
    if (s === 'retirar') {
        const n = cantidad(resto[0]);
        const c = ctx.db.dato<Clan | null>('clan', u.clan, null);
        if (!c || c.lider !== ctx.remitente) return ctx.responder('🛡️ Solo el líder puede retirar.');
        if (!n || n > c.banco) return ctx.responder(`🛡️ El banco del clan tiene *${dinero(c.banco)}*.`);
        ctx.db.cambiarDato<Clan | null, void>('clan', u.clan, null, (x) => { if (x) x.banco -= n; });
        pagar(ctx, n);
        return ctx.responder(`🛡️ Retiraste *${dinero(n)}* del clan.`);
    }
    const c = ctx.db.dato<Clan | null>('clan', u.clan, null);
    if (!c) { cambiarU(ctx.db, ctx.remitente, (x) => { x.clan = ''; }); return ctx.responder('🛡️ Tu clan ya no existe.'); }
    await ctx.responder(`🛡️ *Clan ${c.nombre}*\n👑 Líder: ${arroba(c.lider)}\n👥 Miembros: ${c.miembros.length}\n🏦 Banco: *${dinero(c.banco)}*\n⚔️ Puntos de guerra (semana): *${c.semana === semanaActual() ? c.puntos : 0}*\n\n#clan depositar N · #clan retirar N (líder) · #clan salir`, [c.lider]);
}

async function clanes(ctx: Contexto): Promise<void> {
    const ganador = cerrarGuerra(ctx);
    const l = ctx.db.datosDe<Clan>('clan').map((x) => x.valor).sort((a, b) => (b.semana === semanaActual() ? b.puntos : 0) - (a.semana === semanaActual() ? a.puntos : 0)).slice(0, 15);
    if (!l.length) return ctx.responder('🛡️ No hay clanes. Crea uno con *#clan crear [nombre]*.');
    await ctx.responder(`⚔️ *Guerra de clanes* (el 1º gana ${dinero(PREMIO_GUERRA)} por miembro el lunes)\n\n`
        + l.map((c, i) => `${i + 1}. *${c.nombre}* — ${c.semana === semanaActual() ? c.puntos : 0} pts · ${c.miembros.length} miembros · ${dinero(c.banco)}`).join('\n')
        + (ganador ? `\n\n🏆 Ganó la semana pasada: *${ganador}*` : '') + '\n\n_Puntos: 1 por cada ¥100 depositados esta semana._');
}

// ── Mazmorra ──────────────────────────────────────────────────
const MONSTRUOS = ['Slime', 'Lobo plateado', 'Kobold', 'Esqueleto', 'Goblin', 'Araña gigante', 'Lagarto', 'Gólem de piedra', 'Espectro', 'Minotauro'];
const JEFES = ['Illfang el Señor Kobold', 'Asterius el Rey Toro', 'Nerius el Árbol Maldito', 'Fuscus el Vacío', 'Gólem de Hierro', 'Kagachi el Samurái', 'Dragón de Cristal', 'Segador de Cráneos', 'Hollow Reaper', 'Heathcliff'];
const ARMAS = ['Espada de madera', 'Espada de hierro', 'Anneal Blade', 'Queen\'s Knightsword', 'Elucidator', 'Dark Repulser', 'Lambent Light', 'Excalibur'];

async function mazmorra(ctx: Contexto): Promise<void> {
    const sub = (ctx.args[0] ?? '').toLowerCase();
    if (sub === 'top') {
        const miembros = ctx.esGrupo ? await ctx.participantes() : [ctx.remitente];
        const l = miembros.slice(0, 1_000).map((j) => ({ j, p: leerU(ctx.db, j).mazmorra.piso })).filter((x) => x.p > 1).sort((a, b) => b.p - a.p).slice(0, 10);
        return ctx.responder('🏰 *Top de Aincrad*\n\n' + (l.map((x, i) => `${i + 1}. ${arroba(x.j)} — piso *${x.p}*`).join('\n') || '_Nadie ha subido aún._'), l.map((x) => x.j));
    }
    const curar = (m: { vida: number }, t: number) => { m.vida = Math.min(100, m.vida + Math.floor((Date.now() - t) / MIN) * 2); };
    if (sub === 'perfil' || sub === 'curar') {
        const r = cambiarU(ctx.db, ctx.remitente, (u) => {
            const m = u.mazmorra;
            curar(m, u.esp.mazmorra ?? Date.now());
            u.esp.mazmorra = Date.now();
            let extra = '';
            if (sub === 'curar') { if (u.inv.pocion! > 0) { u.inv.pocion!--; m.vida = Math.min(100, m.vida + 50); extra = '🧪 Usaste una poción (+50).\n'; } else extra = '🧪 No tienes pociones (*#comprar pocion*).\n'; }
            return extra + `🏰 Piso *${m.piso}*/100 · ❤️ ${m.vida}/100 · ⚔️ ${ARMAS[m.arma]} · ✨ ${m.xp} XP`;
        });
        return ctx.responder(r);
    }
    const falta = esperar(ctx, 'mazmorraPelea', 45_000);
    if (falta) return ctx.responder(`⏳ Recupera el aliento: *${tiempo(falta)}*.`);
    const r = cambiarU(ctx.db, ctx.remitente, (u) => {
        const m = u.mazmorra;
        curar(m, u.esp.mazmorra ?? Date.now());
        u.esp.mazmorra = Date.now();
        if (m.vida <= 10) return { txt: `🩸 Estás muy herido/a (❤️ ${m.vida}). Descansa o usa *#mazmorra curar*.`, oro: 0 };
        if (m.piso > 100) return { txt: '👑 ¡Ya conquistaste Aincrad! Eres leyenda.', oro: 0 };
        const jefe = m.piso % 10 === 0;
        const enemigo = jefe ? JEFES[m.piso / 10 - 1]! : elegir(MONSTRUOS);
        const fuerza = (m.arma + 1) * 12 + m.xp / 50, dureza = m.piso * (jefe ? 3 : 1.2);
        const gana = Math.random() < fuerza / (fuerza + dureza);
        const dano = azar(5, jefe ? 40 : 20);
        m.vida = Math.max(0, m.vida - dano);
        if (!gana) return { txt: `⚔️ Piso ${m.piso}: ${enemigo} te derrotó (−${dano} ❤️). Vida: ${m.vida}.`, oro: 0 };
        const oro = Math.round(m.piso * (jefe ? 2_000 : 300));
        m.xp += jefe ? 100 : 15;
        let extra = '';
        if (jefe || prob(0.08)) { if (m.arma < ARMAS.length - 1) { m.arma++; extra = `\n🗡️ ¡Conseguiste *${ARMAS[m.arma]}*!`; } }
        m.piso++;
        return { txt: `⚔️ ${jefe ? '👹 *JEFE* ' : ''}Venciste a *${enemigo}* en el piso ${m.piso - 1} (−${dano} ❤️).\n💰 +${dinero(oro)} · ✨ +${jefe ? 100 : 15} XP · Subes al piso *${m.piso}*${extra}`, oro };
    });
    if (r.oro) { pagar(ctx, r.oro); if (r.txt.includes('JEFE')) anotar(ctx, 'juego'); }
    await ctx.responder(r.txt);
}
