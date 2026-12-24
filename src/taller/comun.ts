// Piezas pequeñas que comparten las partes del taller.

import fs from 'node:fs';
import path from 'node:path';

/** Un error que la app puede mostrar tal cual. */
export class ErrorHttp extends Error { readonly codigo: number; constructor(codigo: number, m: string) { super(m); this.codigo = codigo; } }

export const OBJETO = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {});
export const LISTA = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
export const texto = (x: unknown): string => (typeof x === 'string' ? x : '');
export const corto = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max)}…` : s);
/** Deja el principio y el final: en una salida larga, el error suele estar al final. */
export const puntas = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max * 0.4)}\n…\n${s.slice(-max * 0.6)}` : s);

export function leerJson(archivo: string): Record<string, unknown> {
    try { return OBJETO(JSON.parse(fs.readFileSync(archivo, 'utf8'))); } catch { return {}; }
}
/** Escribe completo o nada: un corte de luz no deja el archivo a medias. */
export function guardarJson(archivo: string, datos: unknown, sangria?: number): void {
    fs.mkdirSync(path.dirname(archivo), { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${archivo}.tmp`, JSON.stringify(datos, null, sangria), { mode: 0o600 });
    fs.renameSync(`${archivo}.tmp`, archivo);
}

/** Solo lo necesario: ninguna clave del servicio llega a Claude ni a sus plugins. */
export function entornoLimpio(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {};
    for (const k of ['PATH', 'HOME', 'LANG', 'TZ', 'USER']) if (process.env[k]) env[k] = process.env[k];
    return env;
}
