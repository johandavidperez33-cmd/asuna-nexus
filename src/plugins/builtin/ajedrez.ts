// Ajedrez entre dos personas: #ajedrez @usuario, luego #mover e2e4 (coronación: e7e8q). Valida jugadas legales,
// jaque, jaque mate, ahogado, enroque y captura al paso. Tablero en texto (sin imágenes).

import type { Contexto } from '../runtime.ts';
import { arroba, objetivo, Partidas, MIN, conAnimaciones } from '../lib/comun.ts';

type Tablero = string[]; // 64 casillas, a8 = 0 … h1 = 63. Mayúsculas = blancas. '.' = vacía.
export interface Estado { t: Tablero; turno: 'w' | 'b'; enroques: string; alPaso: number; }

export function inicial(): Estado {
    return { t: 'rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR'.split(''), turno: 'w', enroques: 'KQkq', alPaso: -1 };
}

const esBlanca = (p: string) => p !== '.' && p === p.toUpperCase();
const color = (p: string) => (p === '.' ? null : esBlanca(p) ? 'w' : 'b');
const fila = (i: number) => Math.floor(i / 8), col = (i: number) => i % 8;
const casilla = (s: string) => (/^[a-h][1-8]$/.test(s) ? (8 - Number(s[1])) * 8 + (s.charCodeAt(0) - 97) : -1);

/** Casillas que la pieza en `i` ataca o a donde se mueve (sin mirar jaque). */
function pseudo(e: Estado, i: number, soloAtaques = false): number[] {
    const p = e.t[i]!, c = color(p), out: number[] = [];
    const tipo = p.toLowerCase();
    const r = fila(i), k = col(i);
    const anadir = (rr: number, kk: number) => { if (rr < 0 || rr > 7 || kk < 0 || kk > 7) return false; const j = rr * 8 + kk; const q = e.t[j]!; if (color(q) === c) return false; out.push(j); return q === '.'; };
    const rayos = (dirs: number[][]) => { for (const [dr, dk] of dirs) { let rr = r + dr!, kk = k + dk!; while (anadir(rr, kk)) { rr += dr!; kk += dk!; } } };
    if (tipo === 'n') for (const [dr, dk] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) anadir(r + dr!, k + dk!);
    if (tipo === 'b' || tipo === 'q') rayos([[1, 1], [1, -1], [-1, 1], [-1, -1]]);
    if (tipo === 'r' || tipo === 'q') rayos([[1, 0], [-1, 0], [0, 1], [0, -1]]);
    if (tipo === 'k') {
        for (const dr of [-1, 0, 1]) for (const dk of [-1, 0, 1]) if (dr || dk) anadir(r + dr, k + dk);
        if (!soloAtaques) {
            const base = c === 'w' ? 60 : 4;
            const enemigo = c === 'w' ? 'b' : 'w';
            if (i === base && !atacada(e, base, enemigo)) {
                if (e.enroques.includes(c === 'w' ? 'K' : 'k') && e.t[base + 1] === '.' && e.t[base + 2] === '.' && !atacada(e, base + 1, enemigo)) out.push(base + 2);
                if (e.enroques.includes(c === 'w' ? 'Q' : 'q') && e.t[base - 1] === '.' && e.t[base - 2] === '.' && e.t[base - 3] === '.' && !atacada(e, base - 1, enemigo)) out.push(base - 2);
            }
        }
    }
    if (tipo === 'p') {
        const d = c === 'w' ? -1 : 1;
        for (const dk of [-1, 1]) {
            const rr = r + d, kk = k + dk;
            if (rr < 0 || rr > 7 || kk < 0 || kk > 7) continue;
            const j = rr * 8 + kk;
            if (soloAtaques || (color(e.t[j]!) && color(e.t[j]!) !== c) || j === e.alPaso) out.push(j);
        }
        if (!soloAtaques) {
            const j = i + 8 * d;
            if (j >= 0 && j < 64 && e.t[j] === '.') { out.push(j); const inicioFila = c === 'w' ? 6 : 1; if (r === inicioFila && e.t[j + 8 * d] === '.') out.push(j + 8 * d); }
        }
    }
    return out;
}

function atacada(e: Estado, i: number, por: 'w' | 'b'): boolean {
    for (let j = 0; j < 64; j++) if (color(e.t[j]!) === por && pseudo(e, j, true).includes(i)) return true;
    return false;
}

export function enJaque(e: Estado, c: 'w' | 'b'): boolean {
    const rey = e.t.indexOf(c === 'w' ? 'K' : 'k');
    return atacada(e, rey, c === 'w' ? 'b' : 'w');
}

export function aplicar(e: Estado, de: number, a: number, corona = 'q'): Estado {
    const t = [...e.t], p = t[de]!, tipo = p.toLowerCase(), c = color(p)!;
    let alPaso = -1, enroques = e.enroques;
    if (tipo === 'p' && a === e.alPaso) t[a + (c === 'w' ? 8 : -8)] = '.';
    if (tipo === 'p' && Math.abs(a - de) === 16) alPaso = (a + de) / 2;
    if (tipo === 'k' && Math.abs(a - de) === 2) { const torreDe = a > de ? de + 3 : de - 4, torreA = a > de ? de + 1 : de - 1; t[torreA] = t[torreDe]!; t[torreDe] = '.'; }
    t[a] = tipo === 'p' && (fila(a) === 0 || fila(a) === 7) ? (c === 'w' ? corona.toUpperCase() : corona.toLowerCase()) : p;
    t[de] = '.';
    if (tipo === 'k') enroques = enroques.replace(c === 'w' ? /[KQ]/g : /[kq]/g, '');
    for (const [sq, l] of [[63, 'K'], [56, 'Q'], [7, 'k'], [0, 'q']] as const) if (de === sq || a === sq) enroques = enroques.replace(l, '');
    return { t, turno: c === 'w' ? 'b' : 'w', enroques, alPaso };
}

export function legales(e: Estado): [number, number][] {
    const out: [number, number][] = [];
    for (let i = 0; i < 64; i++) if (color(e.t[i]!) === e.turno) for (const j of pseudo(e, i)) if (!enJaque(aplicar(e, i, j), e.turno)) out.push([i, j]);
    return out;
}

const FIG: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

export function dibujar(e: Estado): string {
    const filas: string[] = [];
    for (let r = 0; r < 8; r++) filas.push(`${8 - r} ` + e.t.slice(r * 8, r * 8 + 8).map((p, k) => FIG[p] ?? ((r + k) % 2 ? '▪' : '▫')).join(' '));
    return '```\n' + filas.join('\n') + '\n  a b c d e f g h\n```';
}

interface Partida { e: Estado; blancas: string; negras: string }
const partidas = new Partidas<Partida>(500);

export async function ejecutar(original: Contexto): Promise<void> {
    const ctx = conAnimaciones(original);
    if (ctx.comando === 'mover') return mover(ctx);
    const p = partidas.get(ctx.chat);
    if ((ctx.args[0] ?? '').toLowerCase() === 'rendirse') {
        if (!p || ![p.blancas, p.negras].includes(ctx.remitente)) return ctx.responder('♟️ No estás jugando.');
        partidas.delete(ctx.chat);
        const g = ctx.remitente === p.blancas ? p.negras : p.blancas;
        return ctx.responder(`🏳️ ${arroba(ctx.remitente)} se rindió. Gana ${arroba(g)}.`, [ctx.remitente, g]);
    }
    if (p) return ctx.responder(`♟️ Partida en curso (${arroba(p.blancas)} vs ${arroba(p.negras)})\n${dibujar(p.e)}\nTurno: ${p.e.turno === 'w' ? 'blancas' : 'negras'}`, [p.blancas, p.negras]);
    const v = objetivo(ctx);
    if (!v || v === ctx.remitente) return ctx.responder('♟️ Uso: *#ajedrez @usuario* · luego *#mover e2e4* · *#ajedrez rendirse*');
    const n: Partida = { e: inicial(), blancas: ctx.remitente, negras: v };
    partidas.set(ctx.chat, n, 60 * MIN);
    await ctx.responder(`♟️ *Ajedrez*: ${arroba(n.blancas)} (blancas) vs ${arroba(n.negras)} (negras)\n${dibujar(n.e)}\nEmpiezan las blancas: *#mover e2e4*`, [n.blancas, n.negras]);
}

async function mover(ctx: Contexto): Promise<void> {
    const p = partidas.get(ctx.chat);
    if (!p) return ctx.responder('♟️ No hay partida. Empieza con *#ajedrez @usuario*.');
    const toca = p.e.turno === 'w' ? p.blancas : p.negras;
    if (ctx.remitente !== toca) return ctx.responder('⏳ No es tu turno.');
    const m = (ctx.args.join('') || '').toLowerCase().replace(/[\s-]/g, '');
    const de = casilla(m.slice(0, 2)), a = casilla(m.slice(2, 4)), corona = /[qrbn]/.test(m[4] ?? '') ? m[4]! : 'q';
    if (de < 0 || a < 0) return ctx.responder('♟️ Escribe la jugada así: *#mover e2e4*');
    if (!legales(p.e).some(([x, y]) => x === de && y === a)) return ctx.responder('🚫 Jugada ilegal.');
    p.e = aplicar(p.e, de, a, corona);
    partidas.set(ctx.chat, p, 60 * MIN);
    const sig = p.e.turno === 'w' ? p.blancas : p.negras;
    const hay = legales(p.e).length > 0, jaque = enJaque(p.e, p.e.turno);
    if (!hay) {
        partidas.delete(ctx.chat);
        return ctx.responder(`${dibujar(p.e)}\n${jaque ? `♚ *¡JAQUE MATE!* Gana ${arroba(ctx.remitente)} 🏆` : '🤝 *Ahogado*: tablas.'}`, [p.blancas, p.negras]);
    }
    await ctx.responder(`${dibujar(p.e)}\n${jaque ? '⚠️ *¡Jaque!* ' : ''}Turno de ${arroba(sig)}`, [sig]);
}
