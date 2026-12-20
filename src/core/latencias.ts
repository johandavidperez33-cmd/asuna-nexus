// Latencias recientes en un anillo fijo (no crece): sirve para p50/p95/p99 sin guardar historia infinita.
export class Latencias {
    #datos: Float64Array;
    #i = 0;
    #n = 0;

    constructor(capacidad = 2048) {
        this.#datos = new Float64Array(capacidad);
    }

    anotar(ms: number): void {
        this.#datos[this.#i] = ms;
        this.#i = (this.#i + 1) % this.#datos.length;
        if (this.#n < this.#datos.length) this.#n++;
    }

    percentiles(): { n: number; p50: number; p95: number; p99: number; max: number } {
        if (!this.#n) return { n: 0, p50: 0, p95: 0, p99: 0, max: 0 };
        const v = Array.from(this.#datos.subarray(0, this.#n)).sort((a, b) => a - b);
        const p = (q: number) => Math.round(v[Math.min(v.length - 1, Math.floor(q * v.length))]! * 10) / 10;
        return { n: this.#n, p50: p(0.5), p95: p(0.95), p99: p(0.99), max: Math.round(v[v.length - 1]! * 10) / 10 };
    }
}
