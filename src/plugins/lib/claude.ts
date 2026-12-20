// Cliente mínimo de la API de Claude (Messages) con fetch: el proyecto no agrega dependencias.
// La clave se pone desde la app (Ajustes → IA) o en el servidor (/etc/asuna-nexus/env → ANTHROPIC_API_KEY). Nunca en el código.

import { ajuste } from '../../core/ajustes.ts';

export const MODELO_IA = process.env.NEXUS_IA_MODELO || 'claude-opus-5-5';
const clave = () => String(ajuste('ia.clave') || process.env.ANTHROPIC_API_KEY || '');
const modelo = () => process.env.NEXUS_IA_MODELO || String(ajuste('ia.modelo') || MODELO_IA);

export class ErrorIA extends Error {
    codigo: 'sin_clave' | 'apagada' | 'rechazo' | 'limite' | 'fallo';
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
    if (!r.ok) throw new ErrorIA('fallo', `HTTP ${r.status}`);
    const j = await r.json() as { stop_reason?: string; content?: { type: string; text?: string }[] };
    if (j.stop_reason === 'refusal') throw new ErrorIA('rechazo', 'No puedo responder eso');
    const texto = (j.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim();
    if (!texto) throw new ErrorIA('fallo', 'Respuesta vacía');
    return texto.slice(0, 3500);
}

export function explicarErrorIA(e: unknown): string {
    const err = e as ErrorIA;
    if (err.codigo === 'sin_clave') return '🧠 La IA no está configurada todavía. Avísale al Owner.';
    if (err.codigo === 'apagada') return '🧠 La IA está apagada por ahora.';
    if (err.codigo === 'rechazo') return '🙅 No puedo responder eso.';
    if (err.codigo === 'limite') return '🌙 Muchas preguntas a la vez. Intenta en un minuto.';
    return '😵 La IA no respondió. Intenta otra vez en un rato.';
}

const PERSONA_BASE = 'Eres Asuna, una bot de WhatsApp alegre y amable. Responde SIEMPRE en español, corto (máximo 8 líneas), '
    + 'con algún emoji y *negrita* con un solo asterisco. Nada de groserías ni contenido sexual. No inventes datos: si no sabes, dilo.';

/** Personalidad: la de la app si el Owner escribió una; si no, la de fábrica. */
export const persona = () => String(ajuste('ia.personalidad') || PERSONA_BASE);
