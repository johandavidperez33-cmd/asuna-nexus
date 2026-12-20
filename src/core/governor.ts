// Gobernador de memoria y recursos: mide RSS, heap, memoria externa, retraso del event loop
// y RAM libre del sistema, y decide un nivel de presión. Los demás módulos reaccionan a ese nivel.

import { EventEmitter } from 'node:events';
import os from 'node:os';
import { monitorEventLoopDelay, performance, PerformanceObserver, type IntervalHistogram } from 'node:perf_hooks';

export type NivelPresion = 'normal' | 'alta' | 'critica';

export interface Muestra {
    instante: number;
    rssMB: number;
    heapUsadoMB: number;
    heapTotalMB: number;
    externaMB: number;
    buffersMB: number;
    sistemaLibreMB: number;
    sistemaTotalMB: number;
    cpuPorcentaje: number;
    lagP50ms: number;
    lagP99ms: number;
    usoEventLoop: number;
    /** Pausas del recolector de basura en el intervalo. */
    gcVeces: number;
    gcMs: number;
    nivel: NivelPresion;
}

export interface OpcionesGobernador {
    /** Presupuesto de RSS del proceso en MB. 'alta' al 80 %, 'critica' al 95 %. */
    presupuestoMB: number;
    /** RAM libre del sistema por debajo de la cual se considera presión crítica. */
    reservaSistemaMB: number;
    /** Retraso P99 del event loop que se considera presión alta. */
    lagAltoMs: number;
    intervaloMs: number;
    /** Muestras que guarda para ver tendencia (detección de fugas). */
    historial: number;
}

const MB = 1024 * 1024;

export class Gobernador extends EventEmitter<{ nivel: [NivelPresion, Muestra]; muestra: [Muestra] }> {
    #o: OpcionesGobernador;
    #lag: IntervalHistogram;
    #reloj: NodeJS.Timeout | undefined;
    #ultimaCpu = process.cpuUsage();
    #ultimoInstante = performance.now();
    #ultimoElu = performance.eventLoopUtilization();
    #nivel: NivelPresion = 'normal';
    #historial: Muestra[] = [];
    #gc = { veces: 0, ms: 0 };
    #obsGc: PerformanceObserver | undefined;

    constructor(o: OpcionesGobernador) {
        super();
        this.#o = o;
        this.#lag = monitorEventLoopDelay({ resolution: 20 });
    }

    get nivel(): NivelPresion {
        return this.#nivel;
    }

    get historial(): readonly Muestra[] {
        return this.#historial;
    }

    iniciar(): void {
        if (this.#reloj) return;
        this.#lag.enable();
        this.#obsGc = new PerformanceObserver((lista) => { for (const e of lista.getEntries()) { this.#gc.veces++; this.#gc.ms += e.duration; } });
        this.#obsGc.observe({ entryTypes: ['gc'] });
        this.#reloj = setInterval(() => this.medir(), this.#o.intervaloMs);
        this.#reloj.unref();
    }

    detener(): void {
        clearInterval(this.#reloj);
        this.#reloj = undefined;
        this.#lag.disable();
        this.#obsGc?.disconnect();
    }

    medir(): Muestra {
        const mem = process.memoryUsage();
        const ahora = performance.now();
        const cpu = process.cpuUsage(this.#ultimaCpu);
        const transcurridoMs = Math.max(1, ahora - this.#ultimoInstante);
        const elu = performance.eventLoopUtilization(this.#ultimoElu);
        this.#ultimaCpu = process.cpuUsage();
        this.#ultimoInstante = ahora;
        this.#ultimoElu = performance.eventLoopUtilization();

        const m: Omit<Muestra, 'nivel'> = {
            instante: Date.now(),
            rssMB: mem.rss / MB,
            heapUsadoMB: mem.heapUsed / MB,
            heapTotalMB: mem.heapTotal / MB,
            externaMB: mem.external / MB,
            buffersMB: mem.arrayBuffers / MB,
            sistemaLibreMB: os.freemem() / MB,
            sistemaTotalMB: os.totalmem() / MB,
            cpuPorcentaje: ((cpu.user + cpu.system) / 1000 / transcurridoMs) * 100,
            lagP50ms: this.#lag.percentile(50) / 1e6 || 0,
            lagP99ms: this.#lag.percentile(99) / 1e6 || 0,
            usoEventLoop: elu.utilization,
            gcVeces: this.#gc.veces,
            gcMs: Math.round(this.#gc.ms * 10) / 10,
        };
        this.#gc = { veces: 0, ms: 0 };
        this.#lag.reset();
        const nivel = this.#calcularNivel(m);
        const muestra: Muestra = { ...m, nivel };
        this.#historial.push(muestra);
        if (this.#historial.length > this.#o.historial) this.#historial.shift();
        this.emit('muestra', muestra);
        if (nivel !== this.#nivel) {
            this.#nivel = nivel;
            this.emit('nivel', nivel, muestra);
        }
        return muestra;
    }

    #calcularNivel(m: Omit<Muestra, 'nivel'>): NivelPresion {
        const uso = m.rssMB / this.#o.presupuestoMB;
        if (uso >= 0.95 || m.sistemaLibreMB < this.#o.reservaSistemaMB) return 'critica';
        if (uso >= 0.8 || m.lagP99ms >= this.#o.lagAltoMs) return 'alta';
        return 'normal';
    }

    /**
     * Crecimiento del heap en MB por hora, por mínimos cuadrados sobre el historial.
     * Un valor sostenido y positivo durante horas sugiere una fuga. No es prueba de fuga por sí solo.
     */
    tendenciaHeapMBporHora(): number {
        const h = this.#historial;
        if (h.length < 10) return 0;
        const t0 = h[0]!.instante;
        let sx = 0, sy = 0, sxx = 0, sxy = 0;
        for (const m of h) {
            const x = (m.instante - t0) / 3_600_000;
            sx += x; sy += m.heapUsadoMB; sxx += x * x; sxy += x * m.heapUsadoMB;
        }
        const n = h.length;
        const den = n * sxx - sx * sx;
        return den === 0 ? 0 : (n * sxy - sx * sy) / den;
    }
}
