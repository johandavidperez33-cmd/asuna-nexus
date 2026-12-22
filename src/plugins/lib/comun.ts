// Utilidades compartidas por los comandos de juegos y economía.
// Todo lo del usuario (banco, inventario, colecciones, esperas…) vive en UN registro JSON por persona
// (tabla `datos`, ámbito "u"), así cada comando hace una lectura y una escritura.

import { exigirPublica } from '../../core/red-publica.ts';
import type { Contexto } from '../runtime.ts';
import { ajuste } from '../../core/ajustes.ts';
import type { Almacen } from '../../storage/db.ts';

export const dinero = (n: number) => (n >= Number.MAX_VALUE ? '$∞' : `$${Math.floor(n).toLocaleString('es-CO')}`);
export const azar = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
export const elegir = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
export const prob = (p: number) => Math.random() < p;
export const arroba = (jid: string) => '@' + jid.split('@')[0]!.split(':')[0];
export const HORA = 3_600_000, DIA = 86_400_000, MIN = 60_000;

/** Semana (lunes a domingo, hora de Colombia). */
export function semanaActual(t = Date.now()): number {
    return Math.floor(((t - 5 * HORA) / DIA + 3) / 7);
}

export function tiempo(ms: number): string {
    if (ms < MIN) return `${Math.ceil(ms / 1000)} s`;
    const d = Math.floor(ms / DIA), h = Math.floor((ms % DIA) / HORA), m = Math.ceil((ms % HORA) / MIN);
    return [d && `${d} d`, h && `${h} h`, (m || (!d && !h)) && `${m} min`].filter(Boolean).join(' ');
}

export interface Item { n: string; v: number; [k: string]: unknown }

export interface DatosUsuario {
    banco: number;
    bancoT: number;
    inv: Record<string, number>;
    esp: Record<string, number>;
    racha: number;
    rachaT: number;
    stats: Record<string, number>;
    logros: string[];
    perfil: Record<string, string>;
    pokemon: Item[];
    waifus: Item[];
    guerreros: Item[];
    mascota: { nombre: string; tipo: string; hambre: number; feliz: number; limpio: number; t: number } | null;
    negocios: Record<string, number>;
    negocioT: number;
    rango: number;
    acciones: Record<string, number>;
    misiones: { dia: number; hechas: Record<string, number>; cobradas: string[] };
    pareja: string;
    bff: string;
    cumple: string;
    afk: { motivo: string; t: number } | null;
    protegidoHasta: number;
    mazmorra: { piso: number; vida: number; arma: number; xp: number };
    clan: string;
}

const NUEVO = (): DatosUsuario => ({
    banco: 0, bancoT: Date.now(), inv: {}, esp: {}, racha: 0, rachaT: 0, stats: {}, logros: [], perfil: {},
    pokemon: [], waifus: [], guerreros: [], mascota: null, negocios: {}, negocioT: Date.now(), rango: 0, acciones: {},
    misiones: { dia: 0, hechas: {}, cobradas: [] }, pareja: '', bff: '', cumple: '', afk: null, protegidoHasta: 0,
    mazmorra: { piso: 1, vida: 100, arma: 0, xp: 0 }, clan: '',
});

export function leerU(db: Almacen, jid: string): DatosUsuario {
    return { ...NUEVO(), ...db.dato<Partial<DatosUsuario>>('u', jid, {}) };
}

/** Cambia los datos del usuario de forma atómica. La función debe ser síncrona. */
export function cambiarU<R>(db: Almacen, jid: string, fn: (u: DatosUsuario) => R): R {
    return db.transaccion(() => {
        const u = leerU(db, jid);
        const r = fn(u);
        db.guardarDato('u', jid, u);
        return r;
    });
}

export function saldo(ctx: Contexto, jid = ctx.remitente): number {
    return ctx.db.usuario(jid)?.monedas ?? 0;
}

/** Cobra al usuario. El Owner tiene dinero infinito. Devuelve false si no alcanza. */
export function cobrar(ctx: Contexto, n: number, jid = ctx.remitente): boolean {
    if (n <= 0) return true;
    if (jid === ctx.remitente && ctx.esOwner) return true;
    ctx.db.asegurarUsuario(jid);
    return ctx.db.sumarMonedas(jid, -Math.floor(n)) !== null;
}

export function pagar(ctx: Contexto, n: number, jid = ctx.remitente): number {
    if (jid === ctx.remitente && ctx.esOwner) return Infinity;
    ctx.db.asegurarUsuario(jid);
    return ctx.db.sumarMonedas(jid, Math.max(0, Math.floor(n))) ?? 0;
}

export const verSaldo = (ctx: Contexto, jid = ctx.remitente) => (jid === ctx.remitente && ctx.esOwner ? '∞' : dinero(saldo(ctx, jid)));

/**
 * Espera entre usos guardada en disco (sobrevive reinicios). Devuelve los ms que faltan (0 = puede).
 * Si puede, deja marcada la espera.
 */
export function esperar(ctx: Contexto, clave: string, ms: number): number {
    if (ctx.esOwner) return 0;
    return cambiarU(ctx.db, ctx.remitente, (u) => {
        const falta = (u.esp[clave] ?? 0) + ms - Date.now();
        if (falta > 0) return falta;
        u.esp[clave] = Date.now();
        return 0;
    });
}

/** Persona a la que apunta el comando: @mención o mensaje respondido. */
export function objetivo(ctx: Contexto): string | null {
    return ctx.menciones[0] ?? (ctx.citado?.remitente || null);
}

/** Número entero de los argumentos ("10k", "1.000", "todo" → saldo). */
export function cantidad(arg: string | undefined, todo?: number): number | null {
    if (!arg) return null;
    const a = arg.toLowerCase().replace(/[.,$]/g, '');
    if ((a === 'todo' || a === 'all') && todo !== undefined) return todo;
    const m = a.match(/^(\d+)(k|m)?$/);
    if (!m) return null;
    const n = Number(m[1]) * (m[2] === 'k' ? 1_000 : m[2] === 'm' ? 1_000_000 : 1);
    return Number.isInteger(n) && Number.isFinite(n) && n > 0 ? n : null;
}

/** Suma un contador (para misiones y logros). */
export function anotar(ctx: Contexto, que: string, n = 1): void {
    cambiarU(ctx.db, ctx.remitente, (u) => {
        u.stats[que] = (u.stats[que] ?? 0) + n;
        const hoy = Math.floor((Date.now() - 5 * HORA) / DIA);
        if (u.misiones.dia !== hoy) u.misiones = { dia: hoy, hechas: {}, cobradas: [] };
        u.misiones.hechas[que] = (u.misiones.hechas[que] ?? 0) + n;
    });
}

/** Nombre corto para mostrar. */
export function nombreDe(ctx: Contexto, jid: string): string {
    if (jid === ctx.remitente && ctx.nombre) return ctx.nombre;
    return ctx.db.usuario(jid)?.nombre || arroba(jid);
}

/** Juegos en curso en memoria (blackjack, avión…), con vencimiento. Nunca crece sin límite. */
export class Partidas<T> {
    #m = new Map<string, { v: T; hasta: number }>();
    readonly max: number;
    constructor(max = 5_000) { this.max = max; }
    get(k: string): T | undefined {
        const e = this.#m.get(k);
        if (!e) return undefined;
        if (e.hasta < Date.now()) { this.#m.delete(k); return undefined; }
        return e.v;
    }
    set(k: string, v: T, ms: number): void {
        if (this.#m.size >= this.max) for (const [kk, e] of this.#m) if (e.hasta < Date.now() || this.#m.size >= this.max) this.#m.delete(kk); else break;
        this.#m.set(k, { v, hasta: Date.now() + ms });
    }
    delete(k: string): void { this.#m.delete(k); }
}

/** Baraja (Fisher-Yates). */
export function barajar<T>(xs: T[]): T[] {
    for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [xs[i], xs[j]] = [xs[j]!, xs[i]!]; }
    return xs;
}

/** Descarga un JSON o una imagen con tiempo máximo y tamaño máximo. */
export async function traer(url: string, senal: AbortSignal, maxBytes = 8 * 1024 * 1024): Promise<Buffer> {
    const signal = AbortSignal.any([senal, AbortSignal.timeout(20_000)]);
    let r: Response;
    // Las redirecciones se siguen a mano: cada salto se revisa para que nadie llegue a los servicios internos.
    for (let salto = 0; ; salto++) {
        await exigirPublica(url);
        r = await fetch(url, { signal, redirect: 'manual', headers: { 'User-Agent': 'AsunaNexus/2.0' } });
        const destino = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
        if (!destino) break;
        await r.body?.cancel();
        if (salto >= 5) throw new Error('demasiadas redirecciones');
        url = new URL(destino, url).href;
    }
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
    const partes: Buffer[] = [];
    let total = 0;
    for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) {
        total += c.byteLength;
        if (total > maxBytes) throw new Error('demasiado grande');
        partes.push(Buffer.from(c));
    }
    return Buffer.concat(partes);
}

export async function traerJson<T>(url: string, senal: AbortSignal): Promise<T> {
    return JSON.parse((await traer(url, senal, 2 * 1024 * 1024)).toString('utf8')) as T;
}

/**
 * Temporada semanal por grupo: se guarda una foto del top 3 en cada volcado. Cuando cambia la semana,
 * se paga a los de la última foto ($100.000 / $50.000 / $25.000) una sola vez.
 */
export function cerrarTemporada(db: Almacen, grupo: string, semana: number): void {
    const premios = [100_000, 50_000, 25_000];
    db.transaccion(() => {
        const foto = db.dato<{ semana: number; top?: string[]; ganadores?: string[] }>('temporada', grupo, { semana: 0 });
        let ganadores = foto.ganadores;
        if (foto.semana && foto.semana !== semana && foto.top?.length) {
            foto.top.forEach((j, i) => { db.asegurarUsuario(j); db.sumarMonedas(j, premios[i]!); });
            ganadores = foto.top;
        }
        const top = db.actividad(grupo, 'semana', 3, semana).map((a) => a.jid);
        db.guardarDato('temporada', grupo, { semana, top, ganadores });
    });
}

/**
 * Responde con un GIF animado de la acción (nekos.best, luego purrbot) y el texto como pie.
 * Si no hay internet o el GIF falla, manda solo el texto: el juego nunca se queda sin responder.
 */
export async function responderConGif(ctx: Contexto, accion: string, texto: string, menciones: string[] = []): Promise<void> {
    if (!ajuste<boolean>('gif.activos')) return ctx.responder(texto, menciones);
    const fuentes = [
        async () => (await traerJson<{ results?: { url?: string }[] }>(`https://nekos.best/api/v2/${accion}`, ctx.senal)).results?.[0]?.url,
        async () => (await traerJson<{ link?: string }>(`https://api.purrbot.site/v2/img/sfw/${accion}/gif`, ctx.senal)).link,
    ];
    for (const f of fuentes) {
        try {
            const url = await f();
            if (!url) continue;
            const mp4 = await ctx.servicios.media.gifAMp4(await traer(url, ctx.senal, 6 * 1024 * 1024));
            return await ctx.enviar({ video: mp4, gifPlayback: true, caption: texto, mentions: menciones });
        } catch { /* prueba la siguiente fuente */ }
    }
    await ctx.responder(texto, menciones);
}

// ── Animaciones de juegos ─────────────────────────────────────
// Toda respuesta de un juego que diga que alguien ganó, perdió, empató, acertó o falló sale con un GIF que va con
// el momento. Se guardan unos pocos GIF ya convertidos por momento para responder rápido sin pedir uno nuevo cada vez.

const MOMENTOS: [RegExp, string[]][] = [
    [/perdiste|perdió|perdieron|💀|boom|explot|bancarrota|te quedaste sin|eliminad|muri[óo]/i, ['cry', 'facepalm', 'pout']],
    [/empate|empataron/i, ['shrug', 'think']],
    [/ganaste|ganó|ganador|ganaron|🏆|jackpot|victoria|campe[óo]n|felicidades|jaque mate/i, ['dance', 'happy', 'highfive']],
    [/correct|acertaste|adivinaste|bien hecho/i, ['thumbsup', 'nod', 'smile']],
    [/incorrect|fallaste|equivocad|casi\b/i, ['facepalm', 'nope', 'shrug']],
];
const gifsListos = new Map<string, Buffer[]>();

/** Qué GIF va con este texto (o null si no es un momento de juego). */
export function momentoDe(texto: string): string | null {
    for (const [re, acciones] of MOMENTOS) if (re.test(texto)) return acciones[Math.floor(Math.random() * acciones.length)]!;
    return null;
}

async function gifPara(ctx: Contexto, accion: string): Promise<Buffer | null> {
    const listos = gifsListos.get(accion) ?? [];
    // Con 6 guardados, 3 de cada 4 veces se reutiliza uno (rápido); a veces se trae otro para que varíen.
    if (listos.length >= 6 && Math.random() < 0.75) return listos[Math.floor(Math.random() * listos.length)]!;
    // Rápido o nada: si el GIF no llega en 6 s, sale el texto (o uno de los ya guardados).
    const senal = AbortSignal.timeout(6_000);
    const fuentes = [
        async () => (await traerJson<{ results?: { url?: string }[] }>(`https://nekos.best/api/v2/${accion}`, senal)).results?.[0]?.url,
        async () => (await traerJson<{ link?: string }>(`https://api.purrbot.site/v2/img/sfw/${accion}/gif`, senal)).link,
    ];
    for (const f of fuentes) {
        try {
            const url = await f();
            if (!url) continue;
            const mp4 = await ctx.servicios.media.gifAMp4(await traer(url, senal, 6 * 1024 * 1024));
            listos.push(mp4);
            if (listos.length > 8) listos.shift();
            gifsListos.set(accion, listos);
            return mp4;
        } catch { /* siguiente fuente */ }
    }
    return listos.length ? listos[Math.floor(Math.random() * listos.length)]! : null;
}

/** Envuelve el contexto de un juego: sus respuestas de resultado (y las de quien responde después) llevan GIF. */
export function conAnimaciones(ctx: Contexto): Contexto {
    const animar = async (texto: string, menciones: string[], enviar: (c: Record<string, unknown>) => Promise<void>, normal: () => Promise<void>) => {
        const accion = ajuste<boolean>('gif.activos') ? momentoDe(texto) : null;
        if (accion) {
            const mp4 = await gifPara(ctx, accion).catch(() => null);
            if (mp4) { try { return await enviar({ video: mp4, gifPlayback: true, caption: texto, mentions: menciones }); } catch { /* texto */ } }
        }
        await normal();
    };
    return {
        ...ctx,
        responder: (t, m = []) => animar(t, m, ctx.enviar, () => ctx.responder(t, m)),
        escuchar: (clave, ms, fn) => ctx.escuchar(clave, ms, (r) => fn({ ...r, responder: (t, m = []) => animar(t, m, r.enviar, () => r.responder(t, m)) })),
    };
}

/**
 * Acceso +18. Devuelve el motivo si NO se puede (o null si sí).
 * Requisitos: un grupo con *#18on* (lo activa un admin) y que la persona confirme una vez que es mayor de edad (*#mayor18*).
 */
export function bloqueo18(ctx: Contexto): string | null {
    if (!ctx.esGrupo) return '🔞 Los +18 solo funcionan en grupos que los activen con *#18on*.';
    if (!ctx.db.grupo(ctx.chat)?.ajustes['18']) return '🔞 Este grupo tiene los +18 apagados. Un admin los activa con *#18on*.';
    if (!ctx.db.dato<boolean>('mayor18', ctx.remitente, false)) return `🔞 Contenido solo para *mayores de 18*. Si lo eres, confírmalo una vez con *${ctx.prefijo}mayor18*.`;
    return null;
}
