// Cliente mínimo de IA con fetch (sin dependencias). Claude por defecto; cualquier otra IA compatible con OpenAI
// (OpenAI, Gemini, DeepSeek, Groq, OpenRouter, Mistral, xAI o una dirección propia) se elige desde la app.
// Varias IA: la principal (Proveedor + Clave) y de respaldo (una clave por proveedor + orden). Si una falla por
// límite, clave mala o caída, se prueba la siguiente; la última que funcionó va primero por 15 minutos.
// Las claves se ponen desde la app (Ajustes → IA) o en el servidor (/etc/asuna-nexus/env → ANTHROPIC_API_KEY). Nunca en el código.

import { ajuste } from '../../core/ajustes.ts';

export const MODELO_IA = process.env.NEXUS_IA_MODELO || 'claude-opus-5-5';

/** Proveedores compatibles con OpenAI: dirección base y modelo de fábrica (se puede cambiar en la app). */
export const PROVEEDORES: Record<string, { url: string; modelo: string }> = {
    openai: { url: 'https://api.openai.com/v1', modelo: 'gpt-4o-mini' },
    gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', modelo: 'gemini-flash-latest' },
    deepseek: { url: 'https://api.deepseek.com/v1', modelo: 'deepseek-chat' },
    groq: { url: 'https://api.groq.com/openai/v1', modelo: 'llama-3.3-70b-versatile' },
    openrouter: { url: 'https://openrouter.ai/api/v1', modelo: 'openrouter/auto' },
    mistral: { url: 'https://api.mistral.ai/v1', modelo: 'mistral-small-latest' },
    xai: { url: 'https://api.x.ai/v1', modelo: 'grok-3-mini' },
    personalizado: { url: '', modelo: '' },
};
/** Proveedores que pueden tener clave de respaldo (cada uno su ajuste ia.clave.<nombre>). */
export const RESPALDOS = ['claude', 'gemini', 'groq', 'openrouter', 'mistral', 'deepseek', 'openai', 'xai'];

export interface Candidato { proveedor: string; clave: string; modelo: string }

const principal = (): Candidato => {
    const p = String(ajuste('ia.proveedor') || 'claude');
    const elegido = String(ajuste('ia.modelo') || '');
    const m = p === 'claude' ? process.env.NEXUS_IA_MODELO || elegido || MODELO_IA : elegido || PROVEEDORES[p]?.modelo || '';
    return { proveedor: p, clave: String(ajuste('ia.clave') || (p === 'claude' ? process.env.ANTHROPIC_API_KEY : '') || ''), modelo: m };
};
export const modeloActual = () => principal().modelo;

/** Todas las IA con clave, en orden: principal, luego las de respaldo según "Orden". Sin repetir proveedor. */
export function candidatos(): Candidato[] {
    const l: Candidato[] = [];
    const p = principal();
    if (p.clave) l.push(p);
    const orden = String(ajuste('ia.orden') || '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => RESPALDOS.includes(x));
    for (const nombre of [...orden, ...RESPALDOS.filter((x) => !orden.includes(x))]) {
        if (l.some((c) => c.proveedor === nombre)) continue;
        const k = String(ajuste(`ia.clave.${nombre}`) || '');
        if (k) l.push({ proveedor: nombre, clave: k, modelo: nombre === 'claude' ? MODELO_IA : PROVEEDORES[nombre]!.modelo });
    }
    // La última que funcionó, primero (15 min): no se gasta tiempo en una que ya sabemos caída.
    if (ultimaBuena && Date.now() - ultimaBuena.t < 15 * 60_000) {
        const i = l.findIndex((c) => c.proveedor === ultimaBuena!.p);
        if (i > 0) l.unshift(...l.splice(i, 1));
    }
    return l;
}
let ultimaBuena: { p: string; t: number } | null = null;

export class ErrorIA extends Error {
    codigo: 'sin_clave' | 'apagada' | 'rechazo' | 'limite' | 'fallo' | 'clave';
    constructor(codigo: ErrorIA['codigo'], m: string) { super(m); this.codigo = codigo; this.name = 'ErrorIA'; }
}

export const hayIA = () => candidatos().length > 0 && ajuste<boolean>('ia.activa');

/** Una pregunta, una respuesta. Prueba las IA en orden hasta que una responda. */
export async function preguntarIA(sistema: string, mensaje: string, senal: AbortSignal, maxTokens = 1024): Promise<string> {
    if (!ajuste<boolean>('ia.activa')) throw new ErrorIA('apagada', 'IA apagada');
    const lista = candidatos();
    if (!lista.length) throw new ErrorIA('sin_clave', 'Falta la clave de la IA');
    maxTokens = Math.min(maxTokens, ajuste<number>('ia.largo'));
    const fallos: string[] = [];
    let ultimo: ErrorIA | null = null;
    for (const c of lista) {
        if (senal.aborted) break;
        try {
            const r = await preguntarA(c, sistema, mensaje, senal, maxTokens);
            ultimaBuena = { p: c.proveedor, t: Date.now() };
            return r;
        } catch (e) {
            const err = e instanceof ErrorIA ? e : new ErrorIA('fallo', (e as Error).message);
            if (err.codigo === 'rechazo') throw err; // por seguridad: no se busca otra IA que sí responda
            fallos.push(`${c.proveedor}: ${err.message}`);
            ultimo = err;
        }
    }
    const e = new ErrorIA(ultimo?.codigo ?? 'fallo', fallos.join(' | ').slice(0, 600));
    throw e;
}

/** Pregunta a UNA IA concreta (para el botón "Probar IA", que prueba cada una). */
export async function preguntarA(c: Candidato, sistema: string, mensaje: string, senal: AbortSignal, maxTokens: number): Promise<string> {
    if (c.proveedor !== 'claude') return preguntarCompatible(c, sistema, mensaje, senal, maxTokens);
    const k = c.clave;
    const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: AbortSignal.any([senal, AbortSignal.timeout(60_000)]),
        headers: {
            'content-type': 'application/json',
            'x-api-key': k,
            'anthropic-version': '2026-10-21',
            'anthropic-beta': 'server-side-fallback-2026-07-01',
        },
        body: JSON.stringify({
            model: c.modelo,
            max_tokens: maxTokens,
            output_config: { effort: 'low' },
            fallbacks: 'default',
            system: sistema,
            messages: [{ role: 'user', content: mensaje.slice(0, 12_000) }],
        }),
    });
    if (r.status === 429) throw new ErrorIA('limite', 'Demasiadas preguntas (límite)');
    if (!r.ok) throw new ErrorIA(r.status === 401 || r.status === 403 ? 'clave' : 'fallo', await detalle(r, k));
    const j = await r.json() as { stop_reason?: string; content?: { type: string; text?: string }[] };
    if (j.stop_reason === 'refusal') throw new ErrorIA('rechazo', 'No puedo responder eso');
    const texto = (j.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim();
    if (!texto) throw new ErrorIA('fallo', 'Respuesta vacía');
    return texto.slice(0, 3500);
}

/** Cualquier API con el formato de OpenAI (/chat/completions). */
async function preguntarCompatible(c: Candidato, sistema: string, mensaje: string, senal: AbortSignal, maxTokens: number): Promise<string> {
    const base = (c.proveedor === 'personalizado' ? String(ajuste('ia.url') || '') : PROVEEDORES[c.proveedor]?.url ?? '').replace(/\/+$/, '');
    if (!base) throw new ErrorIA('sin_clave', 'Falta la dirección de la API');
    if (!c.modelo) throw new ErrorIA('sin_clave', 'Falta el modelo');
    const r = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        signal: AbortSignal.any([senal, AbortSignal.timeout(60_000)]),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${c.clave}` },
        body: JSON.stringify({
            model: c.modelo,
            max_tokens: maxTokens,
            messages: [{ role: 'system', content: sistema }, { role: 'user', content: mensaje.slice(0, 12_000) }],
        }),
    });
    if (r.status === 429) throw new ErrorIA('limite', 'Demasiadas preguntas (límite)');
    if (!r.ok) throw new ErrorIA(r.status === 401 || r.status === 403 ? 'clave' : 'fallo', await detalle(r, c.clave));
    const j = await r.json() as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
    const ch = j.choices?.[0];
    if (ch?.finish_reason === 'content_filter') throw new ErrorIA('rechazo', 'No puedo responder eso');
    const texto = String(ch?.message?.content ?? '').trim();
    if (!texto) throw new ErrorIA('fallo', 'Respuesta vacía');
    return texto.slice(0, 3500);
}

/** Error del proveedor en pocas palabras (sin la clave), para Incidentes y el botón "Probar IA". */
async function detalle(r: Response, k: string): Promise<string> {
    let t = '';
    try {
        const txt = await r.text();
        try { const j = JSON.parse(txt) as { error?: { message?: string } | string; message?: string }; t = typeof j.error === 'string' ? j.error : j.error?.message ?? j.message ?? txt; } catch { t = txt; }
    } catch { /* sin cuerpo */ }
    if (k) t = t.split(k).join('***');
    return `HTTP ${r.status}${t ? ': ' + t.replace(/\s+/g, ' ').slice(0, 300) : ''}`;
}

export function explicarErrorIA(e: unknown): string {
    const err = e as ErrorIA;
    if (err.codigo === 'sin_clave') return '🧠 La IA no está configurada todavía. Avísale al Owner.';
    if (err.codigo === 'apagada') return '🧠 La IA está apagada por ahora.';
    if (err.codigo === 'rechazo') return '🙅 No puedo responder eso.';
    if (err.codigo === 'clave') return '🔑 Las claves de la IA no sirven o no tienen permiso. Avísale al Owner.';
    if (err.codigo === 'limite') return '🌙 Muchas preguntas a la vez. Intenta en un minuto.';
    return '😵 La IA no respondió. Intenta otra vez en un rato.';
}

const PERSONA_BASE = 'Eres Asuna, una bot de WhatsApp alegre y amable. Responde SIEMPRE en español, corto (máximo 8 líneas), '
    + 'con algún emoji y *negrita* con un solo asterisco. Nada de groserías ni contenido sexual. No inventes datos: si no sabes, dilo.';

/** Personalidad: la de la app si el Owner escribió una; si no, la de fábrica. */
export const persona = () => String(ajuste('ia.personalidad') || PERSONA_BASE);
