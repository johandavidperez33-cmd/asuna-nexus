// Caché LRU con caducidad (TTL) y límite de entradas.
// Usa el orden de inserción de Map: la primera clave es la menos usada. Sin dependencias.

export interface OpcionesCache {
    /** Máximo de entradas: al pasarse, se borra la menos usada. */
    max: number;
    /** Milisegundos que vive una entrada (0 = sin caducidad). */
    ttlMs?: number;
}

interface Entrada<V> {
    valor: V;
    vence: number;
}

export class CacheLRU<K, V> {
    #mapa = new Map<K, Entrada<V>>();
    #max: number;
    #ttl: number;

    constructor(opciones: OpcionesCache) {
        if (!Number.isInteger(opciones.max) || opciones.max < 1) throw new Error('CacheLRU: max debe ser un entero >= 1');
        this.#max = opciones.max;
        this.#ttl = opciones.ttlMs ?? 0;
    }

    get size(): number {
        return this.#mapa.size;
    }

    get(clave: K): V | undefined {
        const e = this.#mapa.get(clave);
        if (!e) return undefined;
        if (e.vence && e.vence <= Date.now()) {
            this.#mapa.delete(clave);
            return undefined;
        }
        // Mover al final = recién usada
        this.#mapa.delete(clave);
        this.#mapa.set(clave, e);
        return e.valor;
    }

    has(clave: K): boolean {
        return this.get(clave) !== undefined;
    }

    set(clave: K, valor: V, ttlMs = this.#ttl): void {
        this.#mapa.delete(clave);
        this.#mapa.set(clave, { valor, vence: ttlMs ? Date.now() + ttlMs : 0 });
        while (this.#mapa.size > this.#max) {
            const primera = this.#mapa.keys().next();
            if (primera.done) break;
            this.#mapa.delete(primera.value);
        }
    }

    delete(clave: K): boolean {
        return this.#mapa.delete(clave);
    }

    clear(): void {
        this.#mapa.clear();
    }

    /** Recorta la caché a una fracción (0..1) de su tamaño; lo usa el gobernador de memoria. */
    recortar(fraccion: number): number {
        const objetivo = Math.floor(this.#mapa.size * Math.min(1, Math.max(0, fraccion)));
        let borradas = 0;
        for (const clave of this.#mapa.keys()) {
            if (this.#mapa.size <= objetivo) break;
            this.#mapa.delete(clave);
            borradas++;
        }
        return borradas;
    }

    /** Borra las entradas vencidas. */
    purgarVencidas(): number {
        const ahora = Date.now();
        let borradas = 0;
        for (const [clave, e] of this.#mapa) {
            if (e.vence && e.vence <= ahora) {
                this.#mapa.delete(clave);
                borradas++;
            }
        }
        return borradas;
    }
}
