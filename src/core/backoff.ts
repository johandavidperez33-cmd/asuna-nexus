// Espera exponencial con jitter y circuit breaker para las reconexiones.

export interface OpcionesBackoff {
    baseMs: number;
    maxMs: number;
    /** Generador aleatorio (se puede fijar en las pruebas). */
    azar?: () => number;
}

/** "Full jitter": un valor al azar entre 0 y min(max, base * 2^intento). */
export function esperaConJitter(intento: number, o: OpcionesBackoff): number {
    const azar = o.azar ?? Math.random;
    const techo = Math.min(o.maxMs, o.baseMs * 2 ** Math.max(0, Math.min(intento, 30)));
    return Math.floor(azar() * techo);
}

export type EstadoCircuito = 'cerrado' | 'abierto' | 'semiabierto';

export interface OpcionesCircuito {
    /** Fallos seguidos que abren el circuito. */
    umbralFallos: number;
    /** Milisegundos que el circuito queda abierto antes de probar otra vez. */
    enfriamientoMs: number;
    ahora?: () => number;
}

/**
 * Circuit breaker clásico. Abierto = no se intenta nada hasta que pase el enfriamiento.
 * Semiabierto = se permite UN intento: si sale bien se cierra; si falla, se vuelve a abrir.
 */
export class Circuito {
    #fallos = 0;
    #abiertoDesde = 0;
    #estado: EstadoCircuito = 'cerrado';
    #o: Required<OpcionesCircuito>;

    constructor(o: OpcionesCircuito) {
        this.#o = { ahora: Date.now, ...o };
    }

    get estado(): EstadoCircuito {
        if (this.#estado === 'abierto' && this.#o.ahora() - this.#abiertoDesde >= this.#o.enfriamientoMs) {
            this.#estado = 'semiabierto';
        }
        return this.#estado;
    }

    get fallos(): number {
        return this.#fallos;
    }

    permite(): boolean {
        return this.estado !== 'abierto';
    }

    exito(): void {
        this.#fallos = 0;
        this.#estado = 'cerrado';
    }

    fallo(): void {
        this.#fallos++;
        if (this.estado === 'semiabierto' || this.#fallos >= this.#o.umbralFallos) {
            this.#estado = 'abierto';
            this.#abiertoDesde = this.#o.ahora();
        }
    }
}

/**
 * Cubeta de fichas: limita cuántas cosas arrancan por segundo (por ejemplo, reconexiones
 * después de reiniciar el servidor), para no lanzar 9.000 conexiones a la vez.
 */
export class CubetaFichas {
    #fichas: number;
    #ultimo: number;
    capacidad: number;
    porSegundo: number;
    #ahora: () => number;

    constructor(capacidad: number, porSegundo: number, ahora: () => number = Date.now) {
        this.capacidad = capacidad;
        this.porSegundo = porSegundo;
        this.#fichas = capacidad;
        this.#ahora = ahora;
        this.#ultimo = ahora();
    }

    #rellenar(): void {
        const t = this.#ahora();
        this.#fichas = Math.min(this.capacidad, this.#fichas + ((t - this.#ultimo) / 1000) * this.porSegundo);
        this.#ultimo = t;
    }

    tomar(): boolean {
        this.#rellenar();
        if (this.#fichas >= 1) {
            this.#fichas -= 1;
            return true;
        }
        return false;
    }

    /** Milisegundos hasta que haya una ficha. */
    esperaMs(): number {
        this.#rellenar();
        if (this.#fichas >= 1 || this.porSegundo <= 0) return 0;
        return Math.ceil(((1 - this.#fichas) / this.porSegundo) * 1000);
    }
}
