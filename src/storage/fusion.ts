// Une en una sola las dos cuentas de una persona: la de su número oculto (LID) y la de su número real.
// Regla: nunca se pierde nada. Lo que se cuenta se suma; lo que es "uno solo" se queda con el del número real.

type Obj = Record<string, any>;
const esObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

const sumar = (a: Obj = {}, b: Obj = {}): Obj => {
    const r: Obj = { ...a };
    for (const [k, v] of Object.entries(b)) r[k] = typeof v === 'number' && typeof r[k] === 'number' ? Math.min(r[k] + v, Number.MAX_VALUE) : r[k] ?? v;
    return r;
};
const mayores = (a: Obj = {}, b: Obj = {}): Obj => {
    const r: Obj = { ...a };
    for (const [k, v] of Object.entries(b)) r[k] = Math.max(Number(r[k] ?? 0), Number(v));
    return r;
};

/** Junta los registros de juego (banco, inventario, colecciones…). `real` manda cuando solo cabe uno. */
export function fusionarJuego(oculto: Obj, real: Obj): Obj {
    const r: Obj = { ...oculto, ...real };
    const n = (o: Obj, k: string) => Number(o[k] ?? 0);
    r.banco = Math.min(n(oculto, 'banco') + n(real, 'banco'), Number.MAX_VALUE);
    for (const k of ['inv', 'stats', 'acciones', 'negocios']) r[k] = sumar(real[k], oculto[k]);
    r.esp = mayores(real.esp, oculto.esp);
    // Las fechas de cobro quedan en la más reciente: unir cuentas no regala intereses.
    for (const k of ['bancoT', 'negocioT', 'rachaT', 'racha', 'rango', 'protegidoHasta']) {
        const v = Math.max(n(oculto, k), n(real, k));
        if (v || k in oculto || k in real) r[k] = v;
    }
    for (const k of ['pokemon', 'waifus', 'guerreros']) r[k] = [...(real[k] ?? []), ...(oculto[k] ?? [])];
    r.logros = [...new Set([...(real.logros ?? []), ...(oculto.logros ?? [])])];
    r.perfil = { ...oculto.perfil, ...real.perfil };
    for (const k of ['pareja', 'bff', 'cumple', 'clan', 'mascota', 'afk']) if (oculto[k] !== undefined || real[k] !== undefined) r[k] = real[k] || oculto[k] || real[k];
    const [mo, mr] = [oculto.mazmorra, real.mazmorra];
    if (mo && mr) r.mazmorra = (mo.piso ?? 0) > (mr.piso ?? 0) || (mo.piso === mr.piso && (mo.xp ?? 0) > (mr.xp ?? 0)) ? mo : mr;
    const [a, b] = [oculto.misiones, real.misiones];
    if (a && b) r.misiones = a.dia === b.dia ? { dia: a.dia, hechas: sumar(b.hechas, a.hechas), cobradas: [...new Set([...(b.cobradas ?? []), ...(a.cobradas ?? [])])] } : a.dia > b.dia ? a : b;
    return r;
}

/** Cambia el LID por el número en cualquier parte de un dato guardado. Si ya estaban los dos, suma o quita el repetido. */
export function cambiarIdentidad(v: unknown, lid: string, pn: string): unknown {
    const re = new RegExp(`(?<!\\d)${lid.replace(/\./g, '\\.')}`, 'g');
    const ir = (x: unknown): unknown => {
        if (typeof x === 'string') return x.replace(re, pn);
        if (Array.isArray(x)) { const l = x.map(ir); return l.every((e) => typeof e === 'string') && l.includes(pn) ? [...new Set(l)] : l; }
        if (!esObj(x)) return x;
        const r: Obj = {};
        for (const [k, w] of Object.entries(x)) {
            const nk = k.replace(re, pn), nw = ir(w);
            r[nk] = nk in r && typeof r[nk] === 'number' && typeof nw === 'number' ? r[nk] + nw : nw;
        }
        return r;
    };
    return ir(v);
}
