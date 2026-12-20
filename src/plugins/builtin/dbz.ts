// Dragon Ball Z: Shenlong da guerreros al azar por rareza. Colección, álbum, fichas, venta y duelos.

import type { Contexto } from '../runtime.ts';
import { dinero, arroba, tiempo, MIN, leerU, cambiarU, pagar, cobrar, objetivo, cantidad, esperar, Partidas, saldo, type Item, responderConGif } from '../lib/comun.ts';
import { pelea } from './pokemon.ts';

type Rareza = 'Común' | 'Raro' | 'Épico' | 'Legendario' | 'Divino';
const R: Record<Rareza, { e: string; p: number; mult: number }> = {
    Común: { e: '⚪', p: 0.5, mult: 1 }, Raro: { e: '🔵', p: 0.28, mult: 2 }, Épico: { e: '🟣', p: 0.15, mult: 4 }, Legendario: { e: '🟡', p: 0.06, mult: 9 }, Divino: { e: '🔴', p: 0.01, mult: 20 },
};

/** [nombre, raza, rareza, poder base, descripción corta]. */
export const GUERREROS: [string, string, Rareza, number, string][] = [
    ['Krillin', 'Humano', 'Común', 80, 'El mejor amigo de Goku, maestro del Destructo Disc.'],
    ['Yamcha', 'Humano', 'Común', 60, 'Ex bandido del desierto, usa el Puño del Lobo.'],
    ['Ten Shin Han', 'Humano', 'Común', 90, 'Guerrero de tres ojos, domina el Kikoho.'],
    ['Chaoz', 'Humano', 'Común', 50, 'Compañero de Ten Shin Han con poderes telequinéticos.'],
    ['Yajirobe', 'Humano', 'Común', 55, 'Samurái glotón que cultiva semillas del ermitaño.'],
    ['Mr. Satán', 'Humano', 'Común', 20, 'El "campeón mundial" que todos creen que venció a Cell.'],
    ['Videl', 'Humano', 'Común', 45, 'Hija de Mr. Satán, aprende a volar con Gohan.'],
    ['Raditz', 'Saiyajin', 'Común', 95, 'El hermano mayor de Goku.'],
    ['Nappa', 'Saiyajin', 'Común', 110, 'Guerrero saiyajin compañero de Vegeta.'],
    ['Saibaman', 'Bioandroide', 'Común', 40, 'Criaturas que explotan al atrapar a su rival.'],
    ['Guldo', 'Alienígena', 'Común', 45, 'Fuerzas Especiales Ginyu: detiene el tiempo.'],
    ['Recoome', 'Alienígena', 'Raro', 130, 'Fuerzas Especiales Ginyu, muy resistente.'],
    ['Burter', 'Alienígena', 'Raro', 125, 'El más rápido del universo (según él).'],
    ['Jeice', 'Alienígena', 'Raro', 125, 'Fuerzas Especiales Ginyu, Crusher Ball.'],
    ['Capitán Ginyu', 'Alienígena', 'Raro', 150, 'Puede cambiar de cuerpo con su rival.'],
    ['Zarbon', 'Alienígena', 'Raro', 140, 'Soldado de élite de Freezer.'],
    ['Dodoria', 'Alienígena', 'Raro', 120, 'Soldado de élite de Freezer.'],
    ['Piccolo', 'Namekiano', 'Raro', 180, 'Namekiano mentor de Gohan, Makankosappo.'],
    ['Androide 16', 'Androide', 'Raro', 170, 'Androide gigante que ama la naturaleza.'],
    ['Androide 17', 'Androide', 'Épico', 230, 'Androide con energía infinita, guardabosques.'],
    ['Androide 18', 'Androide', 'Épico', 220, 'Androide con energía infinita, esposa de Krillin.'],
    ['Trunks del Futuro', 'Saiyajin', 'Épico', 260, 'Viajó en el tiempo para salvar su mundo.'],
    ['Goten', 'Saiyajin', 'Raro', 160, 'Hijo menor de Goku.'],
    ['Trunks', 'Saiyajin', 'Raro', 160, 'Hijo de Vegeta y Bulma.'],
    ['Gotenks', 'Saiyajin', 'Épico', 280, 'Fusión de Goten y Trunks.'],
    ['Gohan', 'Saiyajin', 'Épico', 270, 'Hijo de Goku, vence a Cell como SSJ2.'],
    ['Gohan Definitivo', 'Saiyajin', 'Legendario', 420, 'Poder liberado por el Anciano Kaioshin.'],
    ['Goku', 'Saiyajin', 'Épico', 300, 'El saiyajin criado en la Tierra.'],
    ['Goku SSJ', 'Saiyajin', 'Legendario', 400, 'La transformación que derrotó a Freezer.'],
    ['Goku SSJ3', 'Saiyajin', 'Legendario', 480, 'Cabello largo y poder enorme.'],
    ['Goku SSJ Blue', 'Saiyajin', 'Divino', 700, 'Ki divino combinado con Super Saiyajin.'],
    ['Goku Ultra Instinto', 'Saiyajin', 'Divino', 850, 'El cuerpo reacciona solo.'],
    ['Vegeta', 'Saiyajin', 'Épico', 290, 'El príncipe de los saiyajin.'],
    ['Vegeta SSJ', 'Saiyajin', 'Legendario', 390, 'Orgullo saiyajin transformado.'],
    ['Majin Vegeta', 'Saiyajin', 'Legendario', 440, 'Vegeta bajo el control de Babidi.'],
    ['Vegeta Ultra Ego', 'Saiyajin', 'Divino', 820, 'Poder destructivo que crece con el daño.'],
    ['Vegetto', 'Saiyajin', 'Divino', 900, 'Fusión con pendientes Pothala de Goku y Vegeta.'],
    ['Gogeta', 'Saiyajin', 'Divino', 900, 'Fusión con la danza de Goku y Vegeta.'],
    ['Broly', 'Saiyajin', 'Legendario', 600, 'El legendario Super Saiyajin.'],
    ['Bardock', 'Saiyajin', 'Épico', 210, 'Padre de Goku que se rebeló contra Freezer.'],
    ['Freezer', 'Alienígena', 'Épico', 300, 'Emperador del universo.'],
    ['Freezer Dorado', 'Alienígena', 'Legendario', 650, 'Freezer después de entrenar por primera vez.'],
    ['Cooler', 'Alienígena', 'Épico', 310, 'Hermano mayor de Freezer.'],
    ['Cell', 'Bioandroide', 'Legendario', 450, 'Bioandroide con células de los mejores guerreros.'],
    ['Cell Jr.', 'Bioandroide', 'Raro', 170, 'Pequeños creados por Cell.'],
    ['Majin Buu', 'Majin', 'Épico', 300, 'Buu gordo y bonachón.'],
    ['Kid Buu', 'Majin', 'Legendario', 500, 'La forma original y más peligrosa de Buu.'],
    ['Super Buu', 'Majin', 'Legendario', 470, 'Buu malvado que absorbe guerreros.'],
    ['Dabura', 'Demonio', 'Raro', 190, 'Rey del mundo de los demonios.'],
    ['Babidi', 'Mago', 'Común', 30, 'Hechicero hijo de Bibidi.'],
    ['Kaioshin', 'Dios', 'Raro', 160, 'Supremo Kaioshin del universo 7.'],
    ['Maestro Roshi', 'Humano', 'Raro', 120, 'El Duende Tortuga, creador del Kamehameha.'],
    ['Bills', 'Dios', 'Divino', 950, 'Dios de la Destrucción del universo 7.'],
    ['Whis', 'Ángel', 'Divino', 990, 'Ángel y maestro de Bills.'],
    ['Hit', 'Alienígena', 'Legendario', 600, 'Asesino que salta en el tiempo.'],
    ['Jiren', 'Alienígena', 'Divino', 930, 'El más fuerte del universo 11.'],
    ['Zamasu', 'Dios', 'Legendario', 580, 'Kaioshin que odia a los mortales.'],
    ['Goku Black', 'Dios', 'Legendario', 620, 'Zamasu en el cuerpo de Goku.'],
    ['Kefla', 'Saiyajin', 'Legendario', 640, 'Fusión de Caulifla y Kale.'],
    ['Shenlong', 'Dragón', 'Divino', 999, 'El dragón que concede deseos.'],
];

const porNombre = new Map(GUERREROS.map((g) => [g[0].toLowerCase(), g]));

function guerreroAlAzar(): Item {
    let r = Math.random();
    let rz: Rareza = 'Común';
    for (const [k, v] of Object.entries(R) as [Rareza, typeof R[Rareza]][]) { if (r < v.p) { rz = k; break; } r -= v.p; }
    const pool = GUERREROS.filter((g) => g[2] === rz);
    const g = pool[Math.floor(Math.random() * pool.length)]!;
    const poder = Math.round(g[3] * (0.85 + Math.random() * 0.3) * 10);
    return { n: g[0], v: Math.round(poder * 3 * R[rz].mult), r: rz, cp: poder };
}

const verG = (g: Item, i?: number) => `${i !== undefined ? `${i + 1}. ` : ''}${R[g.r as Rareza]?.e ?? ''} *${g.n}* · Poder ${g.cp} · ${dinero(g.v)}`;

export async function ejecutar(ctx: Contexto): Promise<void> {
    const fn = ({ invocar: invocar, guerreros: guerreros, dbzalbum: album, dbzinfo: info, dbzvender: vender, dbzduelo: duelo, dbzaceptar: aceptar, dbzrechazar: rechazar } as Record<string, (c: Contexto) => Promise<void>>)[ctx.comando];
    if (fn) await fn(ctx);
}

async function invocar(ctx: Contexto): Promise<void> {
    const falta = esperar(ctx, 'invocar', 3 * MIN);
    if (falta) return ctx.responder(`🐉 Las esferas se recargan en *${tiempo(falta)}*.`);
    const g = guerreroAlAzar();
    const n = cambiarU(ctx.db, ctx.remitente, (u) => { u.guerreros.push(g); return u.guerreros.length; });
    await ctx.responder(`🐉 *Shenlong:* "Tu deseo ha sido concedido."\n\n${R[g.r as Rareza].e} *${g.n}* (${g.r})\n⚡ Poder *${g.cp}* · Valor ${dinero(g.v)}\n\nTienes *${n}* guerreros.`);
}

async function guerreros(ctx: Contexto): Promise<void> {
    const quien = objetivo(ctx) ?? ctx.remitente;
    const gs = leerU(ctx.db, quien).guerreros;
    if (!gs.length) return ctx.responder('🐉 Sin guerreros. Usa *#invocar*.');
    const pag = Math.max(1, Number(ctx.args.find((a) => /^\d+$/.test(a))) || 1), desde = (pag - 1) * 25;
    await ctx.responder(`🐉 *Guerreros de ${arroba(quien)}* (${gs.length})\n\n${gs.slice(desde, desde + 25).map((g, i) => verG(g, desde + i)).join('\n')}${gs.length > desde + 25 ? `\n\nMás: *#guerreros ${pag + 1}*` : ''}`, [quien]);
}

async function album(ctx: Contexto): Promise<void> {
    const gs = leerU(ctx.db, ctx.remitente).guerreros;
    const tengo = new Set(gs.map((g) => g.n));
    const lineas = (Object.keys(R) as Rareza[]).map((rz) => {
        const todos = GUERREROS.filter((g) => g[2] === rz);
        return `${R[rz].e} ${rz}: *${todos.filter((g) => tengo.has(g[0])).length}/${todos.length}*`;
    });
    await ctx.responder(`📒 *Tu álbum DBZ* — ${tengo.size}/${GUERREROS.length} distintos\n\n${lineas.join('\n')}`);
}

async function info(ctx: Contexto): Promise<void> {
    const g = porNombre.get(ctx.args.join(' ').toLowerCase());
    if (!g) return ctx.responder(`🔎 No conozco a ese guerrero. Ej: *#dbzinfo Vegeta*\nAlgunos: ${GUERREROS.slice(0, 12).map((x) => x[0]).join(', ')}…`);
    await ctx.responder(`📋 *${g[0]}*\n🧬 Raza: ${g[1]}\n${R[g[2]].e} Rareza: ${g[2]}\n⚡ Poder base: ${g[3] * 10}\n\n_${g[4]}_`);
}

async function vender(ctx: Contexto): Promise<void> {
    const arg = (ctx.args[0] ?? '').toLowerCase();
    const r = cambiarU(ctx.db, ctx.remitente, (u) => {
        if (arg === 'todo') { const v = u.guerreros.reduce((s, g) => s + g.v, 0); const n = u.guerreros.length; u.guerreros = []; return { v, n }; }
        if (arg === 'repetidos') {
            const mejor = new Map<string, Item>();
            for (const g of u.guerreros) if (!mejor.has(g.n) || (mejor.get(g.n)!.cp as number) < (g.cp as number)) mejor.set(g.n, g);
            const quedan = new Set(mejor.values());
            const fuera = u.guerreros.filter((g) => !quedan.has(g));
            u.guerreros = u.guerreros.filter((g) => quedan.has(g));
            return { v: fuera.reduce((s, g) => s + g.v, 0), n: fuera.length };
        }
        const g = u.guerreros.splice(Number(arg) - 1, 1)[0];
        return g && Number(arg) > 0 ? { v: g.v, n: 1 } : null;
    });
    if (!r || !r.n) return ctx.responder('💰 Uso: *#dbzvender [nº]*, *#dbzvender repetidos* o *#dbzvender todo*');
    pagar(ctx, r.v);
    await ctx.responder(`💰 Vendiste *${r.n}* guerrero(s) por *${dinero(r.v)}*.`);
}

interface Reto { de: string; apuesta: number; mio: number }
const retos = new Partidas<Reto>();

async function duelo(ctx: Contexto): Promise<void> {
    const v = objetivo(ctx);
    const nums = ctx.args.filter((a) => /^\d+k?$/.test(a));
    const apuesta = cantidad(nums[0]) ?? 0, mio = Number(nums[1] ?? 1) - 1;
    if (!v || v === ctx.remitente) return ctx.responder('⚔️ Uso: *#dbzduelo @usuario [apuesta] [nº de tu guerrero]*');
    const g = leerU(ctx.db, ctx.remitente).guerreros[mio];
    if (!g) return ctx.responder('⚔️ No tienes ese guerrero.');
    if (apuesta && saldo(ctx) < apuesta && !ctx.esOwner) return ctx.responder('💸 No tienes para esa apuesta.');
    retos.set(v + '|' + ctx.chat, { de: ctx.remitente, apuesta, mio }, 3 * MIN);
    await ctx.responder(`⚔️ ${arroba(ctx.remitente)} reta a ${arroba(v)} con *${g.n}* (Poder ${g.cp})${apuesta ? ` por *${dinero(apuesta)}*` : ''}.\n*#dbzaceptar [nº]* o *#dbzrechazar*`, [ctx.remitente, v]);
}

async function rechazar(ctx: Contexto): Promise<void> {
    if (!retos.get(ctx.remitente + '|' + ctx.chat)) return ctx.responder('⚔️ No tienes retos.');
    retos.delete(ctx.remitente + '|' + ctx.chat);
    await ctx.responder('🏳️ Duelo rechazado.');
}

async function aceptar(ctx: Contexto): Promise<void> {
    const k = ctx.remitente + '|' + ctx.chat;
    const r = retos.get(k);
    if (!r) return ctx.responder('⚔️ No tienes retos.');
    const suyo = leerU(ctx.db, ctx.remitente).guerreros[Number(ctx.args[0] ?? 1) - 1], del = leerU(ctx.db, r.de).guerreros[r.mio];
    if (!suyo || !del) return ctx.responder('⚔️ Elige un guerrero que tengas: *#dbzaceptar [nº]*');
    if (r.apuesta) {
        if (!cobrar(ctx, r.apuesta)) return ctx.responder('💸 No tienes para la apuesta.');
        ctx.db.tocarUsuario(r.de, '');
        if (ctx.db.sumarMonedas(r.de, -r.apuesta) === null) { pagar(ctx, r.apuesta); retos.delete(k); return ctx.responder('💸 El retador ya no tiene la apuesta.'); }
    }
    retos.delete(k);
    const { ganaA, relato } = pelea({ n: del.n, cp: del.cp as number }, { n: suyo.n, cp: suyo.cp as number });
    const ganador = ganaA ? r.de : ctx.remitente;
    if (r.apuesta) ctx.db.sumarMonedas(ganador, r.apuesta * 2);
    await responderConGif(ctx, 'punch', `⚔️ *${del.n}* vs *${suyo.n}*\n\n${relato.join('\n')}\n\n🏆 Gana ${arroba(ganador)}${r.apuesta ? ` (+${dinero(r.apuesta * 2)})` : ''}.`, [r.de, ctx.remitente]);
}

