// Cliente mínimo de IA con fetch (sin dependencias). Claude por defecto; cualquier otra IA compatible con OpenAI
// (OpenAI, Gemini, DeepSeek, Groq, OpenRouter, Mistral, xAI o una dirección propia) se elige desde la app.
// La clave se pone desde la app (Ajustes → IA) o en el servidor (/etc/asuna-nexus/env → ANTHROPIC_API_KEY). Nunca en el código.

import { ajuste } from '../../core/ajustes.ts';

export const MODELO_IA = process.env.NEXUS_IA_MODELO || 'claude-opus-5-5';
const clave = () => String(ajuste('ia.clave') || process.env.ANTHROPIC_API_KEY || '');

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
export const modeloActual = () => modelo();
const proveedor = () => String(ajuste('ia.proveedor') || 'claude');
const modelo = () => {
    const p = proveedor();
    const elegido = String(ajuste('ia.modelo') || '');
    if (p === 'claude') return process.env.NEXUS_IA_MODELO || elegido || MODELO_IA;
    return elegido || PROVEEDORES[p]?.modelo || '';
};

export class ErrorIA extends Error {
    codigo: 'sin_clave' | 'apagada' | 'rechazo' | 'limite' | 'fallo' | 'clave';
    constructor(codigo: ErrorIA['codigo'], m: string) { super(m); this.codigo = codigo; this.name = 'ErrorIA'; }
}

export const hayIA = () => !!clave() && ajuste<boolean>('ia.activa');

/**
 * Una pregunta, una respuesta en texto. `esfuerzo` bajo: son respuestas cortas de chat.
 * Si Claude rechaza por seguridad, la API prueba sola con otro modelo (fallbacks "default").
 */
export async function preguntarIA(sistema: string, mensaje: string, senal: AbortSignal, maxTokens = 1024): Promise<string> {
    if (!ajuste<boolean>('ia.activa')) throw new ErrorIA('apagada', 'IA apagada');
    const k = clave();
    if (!k) throw new ErrorIA('sin_clave', 'Falta la clave de la IA');
    maxTokens = Math.min(maxTokens, ajuste<number>('ia.largo'));
    if (proveedor() !== 'claude') return preguntarCompatible(k, sistema, mensaje, senal, maxTokens);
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
            model: modelo(),
            max_tokens: maxTokens,
            output_config: { effort: 'low' },
            fallbacks: 'default',
            system: sistema,
            messages: [{ role: 'user', content: mensaje.slice(0, 12_000) }],
        }),
    });
    if (r.status === 429) throw new ErrorIA('limite', 'Demasiadas preguntas');
    if (!r.ok) throw new ErrorIA(r.status === 401 || r.status === 403 ? 'clave' : 'fallo', await detalle(r, k));
    const j = await r.json() as { stop_reason?: string; content?: { type: string; text?: string }[] };
    if (j.stop_reason === 'refusal') throw new ErrorIA('rechazo', 'No puedo responder eso');
    const texto = (j.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim();
    if (!texto) throw new ErrorIA('fallo', 'Respuesta vacía');
    return texto.slice(0, 3500);
}

/** Cualquier API con el formato de OpenAI (/chat/completions). */
async function preguntarCompatible(k: string, sistema: string, mensaje: string, senal: AbortSignal, maxTokens: number): Promise<string> {
    const p = proveedor();
    const base = (p === 'personalizado' ? String(ajuste('ia.url') || '') : PROVEEDORES[p]?.url ?? '').replace(/\/+$/, '');
    const m = modelo();
    if (!base) throw new ErrorIA('sin_clave', 'Falta la dirección de la API');
    if (!m) throw new ErrorIA('sin_clave', 'Falta el modelo');
    const r = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        signal: AbortSignal.any([senal, AbortSignal.timeout(60_000)]),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${k}` },
        body: JSON.stringify({
            model: m,
            max_tokens: maxTokens,
            messages: [{ role: 'system', content: sistema }, { role: 'user', content: mensaje.slice(0, 12_000) }],
        }),
    });
    if (r.status === 429) throw new ErrorIA('limite', 'Demasiadas preguntas');
    if (!r.ok) throw new ErrorIA(r.status === 401 || r.status === 403 ? 'clave' : 'fallo', await detalle(r, k));
    const j = await r.json() as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
    const c = j.choices?.[0];
    if (c?.finish_reason === 'content_filter') throw new ErrorIA('rechazo', 'No puedo responder eso');
    const texto = String(c?.message?.content ?? '').trim();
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
    if (err.codigo === 'clave') return '🔑 La clave de la IA no sirve o no tiene permiso. Avísale al Owner.';
    if (err.codigo === 'limite') return '🌙 Muchas preguntas a la vez. Intenta en un minuto.';
    return '😵 La IA no respondió. Intenta otra vez en un rato.';
}

const PERSONA_BASE = 'Eres Asuna, una bot de WhatsApp alegre y amable. Responde SIEMPRE en español, corto (máximo 8 líneas), '
    + 'con algún emoji y *negrita* con un solo asterisco. Nada de groserías ni contenido sexual. No inventes datos: si no sabes, dilo.';

/** Personalidad: la de la app si el Owner escribió una; si no, la de fábrica. */
export const persona = () => String(ajuste('ia.personalidad') || PERSONA_BASE);
