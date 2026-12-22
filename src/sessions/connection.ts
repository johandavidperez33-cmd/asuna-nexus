// Motor de conexión de UNA sesión: máquina de estados explícita + reconexión con espera exponencial,
// jitter y circuit breaker. Una sesión con problemas nunca tumba al resto: todo error queda aquí.

import { EventEmitter } from 'node:events';
import { Circuito, esperaConJitter } from '../core/backoff.ts';

export type EstadoConexion =
    | 'detenida'          // apagada a propósito
    | 'conectando'
    | 'esperando_vinculo' // necesita que el dueño ponga el código de vinculación
    | 'abierta'
    | 'reconectando'      // esperando para reintentar
    | 'cerrada_sesion'    // WhatsApp cerró la sesión (el dueño la quitó): no se reintenta
    | 'reemplazada'       // otra conexión con la misma cuenta la sacó: no se reintenta
    | 'bloqueada'         // WhatsApp la restringió: no se reintenta
    | 'cuarentena';       // falló demasiadas veces o credenciales dañadas: espera revisión

const TRANSICIONES: Record<EstadoConexion, EstadoConexion[]> = {
    detenida: ['conectando'],
    conectando: ['abierta', 'esperando_vinculo', 'reconectando', 'cerrada_sesion', 'reemplazada', 'bloqueada', 'cuarentena', 'detenida'],
    esperando_vinculo: ['abierta', 'reconectando', 'cerrada_sesion', 'reemplazada', 'bloqueada', 'cuarentena', 'detenida'],
    abierta: ['reconectando', 'cerrada_sesion', 'reemplazada', 'bloqueada', 'cuarentena', 'detenida'],
    reconectando: ['conectando', 'cuarentena', 'detenida'],
    cerrada_sesion: ['detenida', 'conectando'],
    reemplazada: ['detenida', 'conectando'],
    bloqueada: ['detenida', 'conectando'],
    cuarentena: ['detenida', 'conectando'],
};

export const ESTADOS_FINALES: ReadonlySet<EstadoConexion> = new Set(['detenida', 'cerrada_sesion', 'reemplazada', 'bloqueada', 'cuarentena']);

/** Lo mínimo que se usa del socket de Baileys (permite probar con un socket falso). */
export interface SocketMinimo {
    ev: {
        on(evento: string, fn: (...args: any[]) => void): void;
        removeAllListeners(evento?: string): void;
    };
    end(error?: Error): void | Promise<void>;
    requestPairingCode?(numero: string): Promise<string>;
    user?: { id: string; name?: string } | undefined;
    authState?: { creds?: { registered?: boolean } };
}

export type FabricaSocket = (sesionId: string) => Promise<SocketMinimo>;

/** Qué hacer según el código con que WhatsApp cerró la conexión (DisconnectReason de Baileys). */
export type Decision = { tipo: 'reintentar'; inmediato: boolean } | { tipo: 'final'; estado: EstadoConexion };

export function clasificarCierre(codigo: number | undefined): Decision {
    switch (codigo) {
        case 401: return { tipo: 'final', estado: 'cerrada_sesion' };   // loggedOut
        case 403: return { tipo: 'final', estado: 'bloqueada' };        // forbidden
        case 440: return { tipo: 'final', estado: 'reemplazada' };      // connectionReplaced
        case 411: return { tipo: 'final', estado: 'cuarentena' };       // multideviceMismatch
        case 500: return { tipo: 'final', estado: 'cuarentena' };       // badSession (credenciales dañadas)
        case 515: return { tipo: 'reintentar', inmediato: true };       // restartRequired (normal tras vincular)
        default: return { tipo: 'reintentar', inmediato: false };       // 408, 428, 503, red caída, desconocido
    }
}

export interface OpcionesConexion {
    baseMs: number;
    maxMs: number;
    /** Fallos seguidos antes de cuarentena. */
    maxFallos: number;
    /** Si la conexión no abre en este tiempo, se considera fallida. */
    timeoutConexionMs: number;
    azar?: () => number;
    /** Turno compartido entre sesiones: ms que hay que esperar para no reconectar todas a la vez. */
    turno?: () => number;
}

export interface EventosConexion {
    estado: [EstadoConexion, EstadoConexion, string];
    socket: [SocketMinimo];
}

export class ConexionSesion extends EventEmitter<EventosConexion> {
    readonly id: string;
    #estado: EstadoConexion = 'detenida';
    #fabrica: FabricaSocket;
    #o: OpcionesConexion;
    #circuito: Circuito;
    #intento = 0;
    #socket: SocketMinimo | undefined;
    #relojReintento: NodeJS.Timeout | undefined;
    #relojTimeout: NodeJS.Timeout | undefined;
    #generacion = 0;
    ultimoError = '';
    conectadaDesde = 0;
    /** Ya estuvo vinculada: tras una cuarentena se vuelve a probar sola. */
    #vinculada = false;

    constructor(id: string, fabrica: FabricaSocket, o: OpcionesConexion) {
        super();
        this.id = id;
        this.#fabrica = fabrica;
        this.#o = o;
        this.#circuito = new Circuito({ umbralFallos: o.maxFallos, enfriamientoMs: o.maxMs * 4 });
    }

    get estado(): EstadoConexion {
        return this.#estado;
    }

    get socket(): SocketMinimo | undefined {
        return this.#estado === 'abierta' || this.#estado === 'esperando_vinculo' ? this.#socket : undefined;
    }

    get intentos(): number {
        return this.#intento;
    }

    #pasar(a: EstadoConexion, motivo = ''): void {
        const de = this.#estado;
        if (de === a) return;
        if (!TRANSICIONES[de].includes(a)) throw new Error(`Transición inválida ${de} → ${a} (${this.id})`);
        this.#estado = a;
        this.emit('estado', a, de, motivo);
    }

    /** Arranca (o rearranca desde un estado final, a pedido del administrador). */
    async iniciar(): Promise<void> {
        if (this.#estado === 'conectando' || this.#estado === 'abierta' || this.#estado === 'esperando_vinculo') return;
        clearTimeout(this.#relojReintento);
        if (ESTADOS_FINALES.has(this.#estado) && this.#estado !== 'detenida') {
            this.#circuito.exito();
            this.#intento = 0;
        }
        await this.#conectar();
    }

    async #conectar(): Promise<void> {
        const gen = ++this.#generacion;
        this.#pasar('conectando');
        let sock: SocketMinimo;
        // El tiempo límite cubre también la creación del socket: si se cuelga, la sesión no queda "conectando" para siempre.
        clearTimeout(this.#relojTimeout);
        const reloj = this.#relojTimeout = setTimeout(() => {
            if (gen === this.#generacion && this.#estado === 'conectando') {
                this.ultimoError = 'tiempo de conexión agotado';
                this.#cerrarSocket();
                this.#alFallar(gen, 408);
            }
        }, this.#o.timeoutConexionMs);
        reloj.unref();
        try {
            sock = await this.#fabrica(this.id);
        } catch (e) {
            clearTimeout(reloj);
            if (gen !== this.#generacion || this.#estado !== 'conectando') return;
            this.ultimoError = (e as Error).message;
            this.#alFallar(gen, undefined);
            return;
        }
        if (gen !== this.#generacion || this.#estado !== 'conectando') { void Promise.resolve(sock.end()).catch(() => {}); return; } // la detuvieron mientras arrancaba
        this.#socket = sock;
        if (sock.authState?.creds?.registered) this.#vinculada = true;

        sock.ev.on('connection.update', (u: { connection?: string; qr?: string; lastDisconnect?: { error?: { output?: { statusCode?: number }; message?: string } } }) => {
            if (gen !== this.#generacion || this.#socket !== sock) return;
            if (u.qr && this.#estado === 'conectando') {
                clearTimeout(this.#relojTimeout);
                this.#pasar('esperando_vinculo', 'falta vincular');
            }
            if (u.connection === 'open') {
                clearTimeout(this.#relojTimeout);
                this.#circuito.exito();
                this.#intento = 0;
                this.ultimoError = '';
                this.conectadaDesde = Date.now();
                this.#vinculada = true;
                this.#pasar('abierta');
            } else if (u.connection === 'close') {
                clearTimeout(this.#relojTimeout);
                const err = u.lastDisconnect?.error;
                this.ultimoError = err?.message ?? 'conexión cerrada';
                this.#cerrarSocket();
                this.#alFallar(gen, err?.output?.statusCode);
            }
        });
        this.emit('socket', sock);
    }

    #alFallar(gen: number, codigo: number | undefined): void {
        if (gen !== this.#generacion || this.#estado === 'detenida') return;
        const d = clasificarCierre(codigo);
        if (d.tipo === 'final') {
            this.#pasar(d.estado, `código ${codigo}`);
            // 500 es también el código genérico de Baileys para errores que no reconoce: se prueba más tarde.
            if (codigo === 500) this.#recuperarDeCuarentena(gen);
            return;
        }
        if (!d.inmediato) this.#circuito.fallo();
        if (this.#circuito.fallos >= this.#o.maxFallos) {
            this.#pasar('cuarentena', `${this.#circuito.fallos} fallos seguidos: ${this.ultimoError}`);
            this.#recuperarDeCuarentena(gen);
            return;
        }
        const espera = d.inmediato ? 0 : Math.max(this.#o.turno?.() ?? 0, esperaConJitter(this.#intento++, { baseMs: this.#o.baseMs, maxMs: this.#o.maxMs, azar: this.#o.azar }));
        this.#pasar('reconectando', `${codigo ?? 'sin código'} · reintento en ${espera} ms`);
        this.#relojReintento = setTimeout(() => {
            if (gen === this.#generacion && this.#estado === 'reconectando') void this.#conectar();
        }, espera);
        this.#relojReintento.unref();
    }

    /** Un corte largo de internet no debe dejar fuera para siempre a una sesión ya vinculada: un intento de vez en cuando. */
    #recuperarDeCuarentena(gen: number): void {
        if (!this.#vinculada) return;
        const espera = this.#o.maxMs * (1 + (this.#o.azar ?? Math.random)()) + (this.#o.turno?.() ?? 0);
        this.#relojReintento = setTimeout(() => {
            if (gen === this.#generacion && this.#estado === 'cuarentena') void this.#conectar();
        }, espera);
        this.#relojReintento.unref();
    }

    #cerrarSocket(): void {
        const s = this.#socket;
        this.#socket = undefined;
        if (!s) return;
        try { s.ev.removeAllListeners(); } catch { /* nada */ }
        try { void Promise.resolve(s.end()).catch(() => {}); } catch { /* nada */ }
    }

    /** Apaga la sesión: suelta listeners y timers (no deja nada vivo en memoria). */
    detener(motivo = 'detenida por el administrador'): void {
        this.#generacion++;
        clearTimeout(this.#relojReintento);
        clearTimeout(this.#relojTimeout);
        this.#cerrarSocket();
        const de = this.#estado;
        if (de !== 'detenida') {
            this.#estado = 'detenida';
            this.emit('estado', 'detenida', de, motivo);
        }
    }

    async pedirCodigoVinculo(numero: string): Promise<string> {
        const s = this.#socket;
        if (!s?.requestPairingCode) throw new Error('La sesión no está lista para vincular');
        if (this.#estado === 'abierta') throw Object.assign(new Error('Esta sesión ya está vinculada'), { name: 'Rechazo', codigo: 'ya_vinculado' });
        // Si un intento anterior quedó a medias (el teléfono puso el código pero WhatsApp cortó antes de
        // terminar), Baileys deja registered=true sin estar conectado: se limpia y se pide un código nuevo.
        if (s.authState?.creds?.registered) s.authState.creds.registered = false;
        return s.requestPairingCode(numero);
    }
}
