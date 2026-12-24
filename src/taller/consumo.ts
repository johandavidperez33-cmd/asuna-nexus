// Cuenta los tokens que gasta el taller: hoy, en esta conversación y en total, por modelo.
// Claude da números acumulados por conversación (y los conserva al retomarla), así que aquí se suman diferencias.

import { guardarJson, leerJson, OBJETO } from './comun.ts';

/** `cache` es lo repetido, que Claude vuelve a leer barato. `usd` es el precio de lista: con el plan no se cobra aparte. */
export interface Gasto { entrada: number; salida: number; cache: number; usd: number }
type PorModelo = Record<string, Gasto>;

const CERO: Gasto = { entrada: 0, salida: 0, cache: 0, usd: 0 };
const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);
const gasto = (x: unknown): Gasto => { const o = OBJETO(x); return { entrada: num(o.entrada), salida: num(o.salida), cache: num(o.cache), usd: num(o.usd) }; };
const mapa = (x: unknown): PorModelo => Object.fromEntries(Object.entries(OBJETO(x)).map(([k, v]) => [k, gasto(v)]));
const mezclar = (a: Gasto, b: Gasto, f: (x: number, y: number) => number): Gasto => ({ entrada: f(a.entrada, b.entrada), salida: f(a.salida, b.salida), cache: f(a.cache, b.cache), usd: f(a.usd, b.usd) });
export const sumar = (m: PorModelo): Gasto => Object.values(m).reduce((a, b) => mezclar(a, b, (x, y) => x + y), CERO);
const dia = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

export class Consumo {
    readonly #archivo: string;
    #sesion: string;
    #previo: PorModelo;
    #conversacion: PorModelo;
    #total: PorModelo;
    #dias: Record<string, PorModelo>;

    constructor(archivo: string) {
        this.#archivo = archivo;
        const j = leerJson(archivo);
        this.#sesion = typeof j.sesion === 'string' ? j.sesion : '';
        this.#previo = mapa(j.previo);
        this.#conversacion = mapa(j.conversacion);
        this.#total = mapa(j.total);
        this.#dias = Object.fromEntries(Object.entries(OBJETO(j.dias)).map(([k, v]) => [k, mapa(v)]));
    }

    /** Recibe el `modelUsage` acumulado de la sesión y devuelve lo que gastó este turno. */
    anotar(sesion: string, uso: unknown): Gasto {
        if (sesion !== this.#sesion) { this.#sesion = sesion; this.#previo = {}; }
        const turno: PorModelo = {};
        for (const [modelo, v] of Object.entries(OBJETO(uso))) {
            const u = OBJETO(v);
            const ahora: Gasto = { entrada: num(u.inputTokens) + num(u.cacheCreationInputTokens), salida: num(u.outputTokens), cache: num(u.cacheReadInputTokens), usd: num(u.costUSD) };
            const antes = this.#previo[modelo] ?? CERO;
            // Si un contador bajó, Claude empezó de cero: todo es nuevo.
            const bajo = ahora.entrada < antes.entrada || ahora.salida < antes.salida || ahora.cache < antes.cache;
            turno[modelo] = bajo ? ahora : mezclar(ahora, antes, (x, y) => Math.max(0, x - y));
            this.#previo[modelo] = ahora;
        }
        const hoy = this.#dias[dia()] ??= {};
        for (const donde of [this.#conversacion, this.#total, hoy]) for (const [m, g] of Object.entries(turno)) donde[m] = mezclar(donde[m] ?? CERO, g, (x, y) => x + y);
        for (const d of Object.keys(this.#dias).sort().slice(0, -30)) delete this.#dias[d];
        this.#guardar();
        return sumar(turno);
    }

    nueva(): void { this.#sesion = ''; this.#previo = {}; this.#conversacion = {}; this.#guardar(); }

    resumen(): { hoy: Gasto; conversacion: Gasto } { return { hoy: sumar(this.#dias[dia()] ?? {}), conversacion: sumar(this.#conversacion) }; }
    detalle(): Record<string, unknown> {
        return { hoy: this.#dias[dia()] ?? {}, conversacion: this.#conversacion, total: this.#total, dias: Object.entries(this.#dias).sort().map(([d, m]) => ({ dia: d, ...sumar(m) })) };
    }
    #guardar(): void {
        try { guardarJson(this.#archivo, { sesion: this.#sesion, previo: this.#previo, conversacion: this.#conversacion, total: this.#total, dias: this.#dias }); }
        catch (e) { console.error('taller: no pude guardar el consumo:', e); }
    }
}
