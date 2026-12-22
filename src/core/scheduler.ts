// Planificador con prioridades P0..P4, colas acotadas, límite de concurrencia y tiempo máximo.
// P0 seguridad/sesiones · P1 mensajes · P2 comandos · P3 multimedia · P4 mantenimiento.

export type Prioridad = 0 | 1 | 2 | 3 | 4;

export interface Tarea<T> {
    prioridad: Prioridad;
    nombre: string;
    /** Tiempo máximo en ms. Al vencer, se aborta la señal y la tarea se da por fallida. */
    timeoutMs: number;
    ejecutar: (senal: AbortSignal) => Promise<T>;
    /** Quién la pidió (id de la sesión). Con la misma prioridad se atiende un turno por origen, no por orden de llegada. */
    origen?: string;
}

export class ColaLlena extends Error {
    constructor(prioridad: Prioridad) {
        super(`Cola P${prioridad} llena`);
        this.name = 'ColaLlena';
    }
}

export class TareaVencida extends Error {
    constructor(nombre: string, ms: number) {
        super(`La tarea "${nombre}" pasó de ${ms} ms`);
        this.name = 'TareaVencida';
    }
}

interface EnCola {
    tarea: Tarea<unknown>;
    resolver: (v: unknown) => void;
    rechazar: (e: unknown) => void;
}

export interface OpcionesPlanificador {
    /** Tareas que corren a la vez (en total). */
    concurrencia: number;
    /** Máximo de tareas esperando, por prioridad. */
    limitesCola: [number, number, number, number, number];
}

export interface EstadisticasPlanificador {
    enCurso: number;
    esperando: number[];
    completadas: number;
    fallidas: number;
    rechazadas: number;
    vencidas: number;
    /** Prioridad más baja que se acepta (las de número mayor se rechazan). */
    admiteHasta: Prioridad;
}

export class Planificador {
    /** Por prioridad: una fila por origen. El orden del Map es el turno: quien fue atendido pasa al final. */
    #colas: Map<string, EnCola[]>[] = [new Map(), new Map(), new Map(), new Map(), new Map()];
    #esperando = [0, 0, 0, 0, 0];
    #enCurso = 0;
    #o: OpcionesPlanificador;
    #admiteHasta: Prioridad = 4;
    #stats = { completadas: 0, fallidas: 0, rechazadas: 0, vencidas: 0 };

    constructor(o: OpcionesPlanificador) {
        this.#o = { ...o, limitesCola: [...o.limitesCola] };
    }

    get concurrencia(): number {
        return this.#o.concurrencia;
    }

    set concurrencia(n: number) {
        this.#o.concurrencia = Math.max(1, Math.floor(n));
        this.#bombear();
    }

    /** Con presión de memoria se dejan de admitir las tareas menos importantes. P0 y P1 siempre pasan. */
    set admiteHasta(p: Prioridad) {
        this.#admiteHasta = (p < 1 ? 1 : p) as Prioridad;
    }

    get admiteHasta(): Prioridad {
        return this.#admiteHasta;
    }

    encolar<T>(tarea: Tarea<T>): Promise<T> {
        const p = tarea.prioridad;
        const filas = this.#colas[p]!, origen = tarea.origen ?? '', limite = this.#o.limitesCola[p];
        // Un solo sub-bot no puede ocupar más de la mitad de la fila: los demás siempre encuentran lugar.
        if (p > this.#admiteHasta || this.#esperando[p]! >= limite || (origen && (filas.get(origen)?.length ?? 0) >= Math.ceil(limite / 2))) {
            this.#stats.rechazadas++;
            return Promise.reject(new ColaLlena(p));
        }
        return new Promise<T>((resolver, rechazar) => {
            const fila = filas.get(origen);
            const item = { tarea, resolver: resolver as (v: unknown) => void, rechazar };
            if (fila) fila.push(item); else filas.set(origen, [item]);
            this.#esperando[p]!++;
            this.#bombear();
        });
    }

    /** Descarta lo que espera con prioridad >= p (se rechaza con ColaLlena). Devuelve cuántas. */
    descartarDesde(p: Prioridad): number {
        let n = 0;
        for (let i = Math.max(p, 1); i <= 4; i++) {
            const filas = [...this.#colas[i]!.values()];
            this.#colas[i]!.clear();
            this.#esperando[i] = 0;
            for (const t of filas.flat()) {
                t.rechazar(new ColaLlena(i as Prioridad));
                n++;
            }
        }
        this.#stats.rechazadas += n;
        return n;
    }

    estadisticas(): EstadisticasPlanificador {
        return {
            enCurso: this.#enCurso,
            esperando: [...this.#esperando],
            ...this.#stats,
            admiteHasta: this.#admiteHasta,
        };
    }

    #siguiente(): EnCola | undefined {
        for (let p = 0; p < 5; p++) {
            const filas = this.#colas[p]!;
            for (const [origen, fila] of filas) {
                const item = fila.shift()!;
                filas.delete(origen);
                if (fila.length) filas.set(origen, fila);
                this.#esperando[p]!--;
                return item;
            }
        }
        return undefined;
    }

    #bombear(): void {
        while (this.#enCurso < this.#o.concurrencia) {
            const item = this.#siguiente();
            if (!item) return;
            this.#enCurso++;
            void this.#correr(item);
        }
    }

    async #correr({ tarea, resolver, rechazar }: EnCola): Promise<void> {
        const control = new AbortController();
        let reloj: NodeJS.Timeout | undefined;
        const vencida = new Promise<never>((_, no) => {
            reloj = setTimeout(() => {
                control.abort();
                no(new TareaVencida(tarea.nombre, tarea.timeoutMs));
            }, tarea.timeoutMs);

        });
        try {
            const r = await Promise.race([tarea.ejecutar(control.signal), vencida]);
            this.#stats.completadas++;
            resolver(r);
        } catch (e) {
            if (e instanceof TareaVencida) this.#stats.vencidas++;
            else this.#stats.fallidas++;
            rechazar(e);
        } finally {
            clearTimeout(reloj);
            this.#enCurso--;
            this.#bombear();
        }
    }
}
