// Vincular desde la página (asunabot.com/vincular), sin escribir el número:
//  1. La página pide un turno y abre WhatsApp con "#vincular 123456" ya escrito.
//  2. Al llegar ese mensaje al bot oficial, WhatsApp demuestra de quién es el número: solo se vincula el de quien escribe.
//  3. La página, que tiene el secreto del turno, muestra el código de vinculación y avisa cuando quedó conectado.
import { randomBytes, randomInt } from 'node:crypto';

export type Fase = 'esperando' | 'generando' | 'codigo' | 'vinculado' | 'error';
interface Turno { clave: string; fase: Fase; vence: number; numero?: string; dueno?: string; sesion?: string; codigo?: string; codigoHasta?: number; pedidos: number; motivo?: string }
export interface Vinculador {
    crearSubbot(numero: string, dueno: string): Promise<{ codigo: string; sesionId: string }>;
    abierta(sesion: string): boolean;
}

const TURNO_MS = 10 * 60_000, CODIGO_MS = 60_000, MAX_TURNOS = 2_000, MAX_PEDIDOS = 3;
const MOTIVOS: Record<string, string> = {
    ya_vinculado: 'Tu número ya está vinculado. Si no lo has activado, busca la app y los pasos en tu propio chat de WhatsApp (el que tienes contigo).',
    sin_capacidad: 'El bot está lleno en este momento. Intenta más tarde.',
    sin_socket: 'WhatsApp tardó en responder. Pide otro código.',
    no_disponible: 'Tu sesión no está disponible. Escríbele al administrador del bot.',
};

export class Turnos {
    #porTicket = new Map<string, Turno>();
    #porClave = new Map<string, string>();
    #v: Vinculador;
    #ahora: () => number;
    constructor(v: Vinculador, ahora: () => number = Date.now) { this.#v = v; this.#ahora = ahora; }

    /** Un turno nuevo, o null si hay demasiados abiertos. */
    crear(): { ticket: string; clave: string } | null {
        this.#limpiar();
        if (this.#porTicket.size >= MAX_TURNOS) return null;
        let clave: string;
        do clave = String(randomInt(100_000, 1_000_000)); while (this.#porClave.has(clave));
        const ticket = randomBytes(16).toString('hex');
        this.#porTicket.set(ticket, { clave, fase: 'esperando', vence: this.#ahora() + TURNO_MS, pedidos: 0 });
        this.#porClave.set(clave, ticket);
        return { ticket, clave };
    }

    /** Llegó "#vincular 123456" desde `numero`. La clave sirve una sola vez. */
    async confirmar(clave: string, numero: string, dueno: string): Promise<boolean> {
        this.#limpiar();
        const ticket = this.#porClave.get(clave), t = ticket ? this.#porTicket.get(ticket) : undefined;
        if (!t) return false;
        this.#porClave.delete(clave);
        Object.assign(t, { numero, dueno });
        await this.#pedir(t);
        return true;
    }

    /** Otro código para el mismo número ya confirmado. */
    async otro(ticket: string): Promise<boolean> {
        this.#limpiar();
        const t = this.#porTicket.get(ticket);
        if (!t?.numero || t.fase === 'generando' || t.fase === 'vinculado' || t.pedidos >= MAX_PEDIDOS || (t.codigoHasta ?? 0) > this.#ahora()) return false;
        await this.#pedir(t);
        return true;
    }

    estado(ticket: string): { fase: Fase; codigo?: string; segundos?: number; motivo?: string; otro?: boolean } | null {
        this.#limpiar();
        const t = this.#porTicket.get(ticket);
        if (!t) return null;
        if (t.fase === 'codigo' && this.#v.abierta(t.sesion!)) { t.fase = 'vinculado'; delete t.codigo; }
        if (t.fase === 'codigo') {
            const segundos = Math.max(0, Math.ceil((t.codigoHasta! - this.#ahora()) / 1000));
            return { fase: 'codigo', codigo: t.codigo, segundos, otro: !segundos && t.pedidos < MAX_PEDIDOS };
        }
        return { fase: t.fase, motivo: t.motivo, otro: t.fase === 'error' && t.motivo === MOTIVOS.sin_socket && t.pedidos < MAX_PEDIDOS };
    }

    async #pedir(t: Turno): Promise<void> {
        t.fase = 'generando'; t.pedidos++; delete t.motivo;
        t.vence = this.#ahora() + TURNO_MS;
        try {
            const r = await this.#v.crearSubbot(t.numero!, t.dueno!);
            Object.assign(t, { fase: 'codigo', codigo: r.codigo, sesion: r.sesionId, codigoHasta: this.#ahora() + CODIGO_MS });
        } catch (e) {
            t.fase = 'error';
            t.motivo = MOTIVOS[(e as { codigo?: string }).codigo ?? ''] ?? 'No se pudo generar el código. Empieza de nuevo en un momento.';
        }
    }

    #limpiar(): void {
        const ahora = this.#ahora();
        for (const [k, t] of this.#porTicket) if (t.vence < ahora && t.fase !== 'generando') { this.#porTicket.delete(k); this.#porClave.delete(t.clave); }
    }
}

let activos: Turnos | null = null;
/** Los turnos del proceso que atiende la página y el bot oficial. */
export const ponerTurnos = (t: Turnos | null): void => { activos = t; };
export const turnos = (): Turnos | null => activos;
