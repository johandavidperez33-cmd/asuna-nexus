// "¿Quisiste decir…?": cuando alguien escribe mal un comando, busca el más parecido.
// Barato: unos cientos de nombres cortos, con corte temprano. Sin RAM extra ni dependencias.

/** Minúsculas y sin tildes: "Menú" y "menu" son lo mismo. */
export function normalizar(s: string): string {
    return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Distancia de edición (letras cambiadas, de más, de menos o volteadas: "dialy" → "daily" = 1).
 * Devuelve `max + 1` en cuanto sabe que se pasa de `max`.
 */
export function distancia(a: string, b: string, max: number): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let ante: number[] = [];
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const fila = [i];
        let menor = i;
        for (let j = 1; j <= b.length; j++) {
            const costo = a[i - 1] === b[j - 1] ? 0 : 1;
            let v = Math.min(prev[j]! + 1, fila[j - 1]! + 1, prev[j - 1]! + costo);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, ante[j - 2]! + 1);
            fila.push(v);
            if (v < menor) menor = v;
        }
        if (menor > max) return max + 1;
        ante = prev;
        prev = fila;
    }
    return prev[b.length]!;
}

/** Cuántos errores se perdonan según lo largo de lo escrito. */
function tolerancia(n: number): number {
    return n <= 2 ? 0 : n <= 4 ? 1 : n <= 8 ? 2 : 3;
}

/**
 * Hasta 3 comandos parecidos a `escrito`, del más al menos parecido. Vacío si nada se parece
 * lo suficiente (así no responde a "...", "!!!" ni a palabras sueltas).
 */
export function sugerirComando(escrito: string, candidatos: Iterable<string>): string[] {
    const e = normalizar(escrito);
    if (e.length < 2 || e.length > 25 || !/^[a-z0-9ñ]+$/.test(e) || /^\d+$/.test(e)) return [];
    const max = tolerancia(e.length);
    const puntos = new Map<string, { c: string; d: number }>();
    const vistos = new Map<string, number>();
    for (const c of candidatos) {
        const n = normalizar(c);
        if (/^\d+$/.test(n)) continue; // atajos del menú (#1, #02…): no se sugieren
        let d = distancia(e, n, max);
        // Empezó a escribirlo y no terminó: "#bal" → balance.
        if (d > max && e.length >= 3 && n.startsWith(e)) d = max;
        // Escribió de más: "#menuu2", "#pingg".
        if (d > max && e.length >= 4 && e.startsWith(n) && n.length >= 3 && e.length - n.length <= 2) d = max;
        if (d > max) continue;
        // En palabras cortas casi nadie se equivoca en la primera letra: evita "#jaja" → paja.
        if (d > 0 && e.length <= 5 && e[0] !== n[0] && !(e[0] === n[1] && e[1] === n[0])) continue;
        const ya = vistos.get(n); // "menu" y "menú": una sola vez
        if (ya !== undefined && ya <= d) continue;
        vistos.set(n, d);
        puntos.set(n, { c, d });
    }
    if (!puntos.size) return [];
    const mejor = Math.min(...[...puntos.values()].map((x) => x.d));
    // Solo los que empatan con el mejor: más vale una sugerencia buena que tres dudosas.
    return [...puntos.values()].filter((x) => x.d === mejor)
        .sort((x, y) => Math.abs(x.c.length - e.length) - Math.abs(y.c.length - e.length) || x.c.localeCompare(y.c))
        .slice(0, 3).map((x) => x.c);
}

/** Objetos de la tienda: si alguien escribe "#escudo", se le explica cómo comprarlo. (Una prueba comprueba que coincida con TIENDA.) */
const OBJETOS: Record<string, string> = { escudo: '🛡️', trebol: '🍀', anillo: '💍', pocion: '🧪', piedra: '🪨', caña: '🎣', pico: '⛏️' };

export function objetoTienda(escrito: string): { nombre: string; emoji: string } | undefined {
    const e = normalizar(escrito);
    for (const [nombre, emoji] of Object.entries(OBJETOS)) if (normalizar(nombre) === e) return { nombre, emoji };
    return undefined;
}

const CHARLA = new Set(['hola', 'holis', 'buenas', 'buenos', 'gracias', 'bueno', 'claro', 'vale', 'dale', 'listo', 'bien', 'nada', 'nose', 'que', 'como', 'por', 'pero', 'para', 'los', 'las', 'una', 'com', 'net', 'org', 'lol', 'xdd', 'mmm', 'uff', 'wow', 'okay', 'oka', 'sip', 'nop', 'chao', 'adios']);

/** ¿Lo escrito tiene pinta de comando? No lo son las risas, los saludos, los números ni las letras repetidas. */
export function pareceComando(escrito: string): boolean {
    const e = normalizar(escrito);
    if (!/^[a-z][a-z0-9]{2,19}$/.test(e) || CHARLA.has(e)) return false;
    return !/^[jhaeiou]+$/.test(e) && !/^x+d+$/.test(e) && !/(.)\1\1/.test(e);
}
