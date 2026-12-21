// Vincular desde la página (asunabot.com/vincular), sin mandarle mensajes a nadie:
//  - Número nuevo: se escribe en la página y ahí mismo sale el código. Solo su titular puede usarlo, en su WhatsApp.
//  - Número que ya tuvo bot: pedir otro código cortaría esa sesión, así que el titular lo confirma mandando
//    "#vincular 123456" al bot oficial (así nadie tumba el bot de otro escribiendo su número).
//  El turno es secreto de quien abrió la página; si no se completa, la sesión a medias se borra sola.
import { randomBytes, randomInt } from 'node:crypto';

export type Fase = 'esperando' | 'generando' | 'codigo' | 'vinculado' | 'error';
interface Turno { clave: string; fase: Fase; vence: number; numero?: string; dueno?: string; sesion?: string; codigo?: string; codigoHasta?: number; pedidos: number; motivo?: string }
export interface Vinculador {
    crearSubbot(numero: string, dueno: string): Promise<{ codigo: string; sesionId: string }>;
    abierta(sesion: string): boolean;
    /** El número ya se vinculó alguna vez: pide confirmación del titular. */
    conocido?(numero: string): boolean;
    /** El número como lo tiene registrado WhatsApp; null si no tiene WhatsApp. */
    real?(numero: string): Promise<string | null>;
    /** El turno murió sin vincularse. */
    descartar?(numero: string): void;
}

const HORA_MS = 60 * 60_000, MAX_POR_NUMERO = 3, MAX_POR_HORA = 300;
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
    #pedidosNumero = new Map<string, number[]>();
    #hora: number[] = [];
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

    /** Número escrito en la página: el código se genera sin esperar mensajes. */
    directo(numero: string): { ticket: string } | { motivo: string; confirmar?: boolean } {
        this.#limpiar();
        const ahora = this.#ahora();
        if (this.#v.conocido?.(numero)) return { motivo: 'Este número ya tuvo un bot. Para volver a vincularlo, confirma que es tuyo con un mensaje.', confirmar: true };
        const previos = (this.#pedidosNumero.get(numero) ?? []).filter((t) => t > ahora - HORA_MS);
        this.#hora = this.#hora.filter((t) => t > ahora - HORA_MS);
        if ((previos.at(-1) ?? 0) > ahora - CODIGO_MS) return { motivo: 'Acabas de pedir un código para ese número. Espera un minuto.' };
        if (previos.length >= MAX_POR_NUMERO) return { motivo: 'Ese número pidió muchos códigos. Intenta en una hora.' };
        if (this.#hora.length >= MAX_POR_HORA) return { motivo: 'Hay mucha gente vinculando. Intenta más tarde.' };
        const t = this.crear();
        if (!t) return { motivo: 'Hay mucha gente vinculando. Intenta en unos minutos.' };
        this.#pedidosNumero.set(numero, [...previos, ahora]);
        this.#hora.push(ahora);
        void this.confirmar(t.clave, numero, numero + '@s.whatsapp.net');
        return { ticket: t.ticket };
    }

    /** Lo mismo que la página, pero de una vez: espera el código. Para quien pide #code con el número oculto. */
    async codigoPara(escrito: string, esperaMs = 80_000): Promise<{ codigo: string } | { motivo: string }> {
        const numero = this.#v.real ? await this.#v.real(escrito) : escrito;
        if (!numero) return { motivo: 'Ese número no tiene WhatsApp. Revísalo y escríbelo con el código de país.' };
        const r = this.directo(numero);
        if ('motivo' in r) return { motivo: r.confirmar ? 'Ese número ya tuvo un bot. Pídele al administrador que lo revise para volver a vincularlo.' : r.motivo };
        for (const fin = Date.now() + esperaMs; Date.now() < fin;) {
            const e = this.estado(r.ticket);
            if (e?.codigo) return { codigo: e.codigo };
            if (!e || e.fase === 'error') return { motivo: e?.motivo ?? 'No se pudo generar el código. Intenta de nuevo.' };
            await new Promise((ok) => setTimeout(ok, 250));
        }
        return { motivo: 'WhatsApp tardó en responder. Intenta de nuevo en un minuto.' };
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

    limpiar(): void { this.#limpiar(); }

    #limpiar(): void {
        const ahora = this.#ahora();
        for (const [k, t] of this.#porTicket) if (t.vence < ahora && t.fase !== 'generando') {
            this.#porTicket.delete(k); this.#porClave.delete(t.clave);
            if (t.numero && t.fase !== 'vinculado' && ![...this.#porTicket.values()].some((o) => o.numero === t.numero)) this.#v.descartar?.(t.numero);
        }
        for (const [n, l] of this.#pedidosNumero) if (l.at(-1)! < ahora - HORA_MS) this.#pedidosNumero.delete(n);
    }
}

let activos: Turnos | null = null;
/** Los turnos del proceso que atiende la página y el bot oficial. */
export const ponerTurnos = (t: Turnos | null): void => { activos = t; };
export const turnos = (): Turnos | null => activos;
