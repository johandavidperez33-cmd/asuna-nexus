// IA: #ia, #resumen, #roast, #historia (Claude) · #traducir (Google Translate, sin clave) · #imaginar (imagen por IA).
import type { Contexto } from '../runtime.ts';
import { preguntarIA, explicarErrorIA, persona } from '../lib/claude.ts';
import { arroba, traer, traerJson } from '../lib/comun.ts';
import { recuerdosDe } from './herramientas.ts';

const P = (ctx: Contexto) => ctx.prefijo;

async function conIA(ctx: Contexto, sistema: string, mensaje: string, max = 1024): Promise<void> {
    await ctx.reaccionar('🧠');
    try {
        await ctx.responder(await preguntarIA(sistema, mensaje, ctx.senal, max));
    } catch (e) {
        const err = e as Error & { codigo?: string };
        if (err.codigo !== 'apagada') { try { ctx.db.incidente('aviso', 'ia', String(err.message).slice(0, 350)); } catch { /* sin registro */ } }
        await ctx.responder(explicarErrorIA(e));
    }
}

/** Historias por chat: los turnos se guardan en RAM; #historia fin la cierra. */
const historias = new Map<string, { partes: string[]; hasta: number }>();

const IDIOMAS: Record<string, string> = {
    ingles: 'en', inglés: 'en', english: 'en', en: 'en', espanol: 'es', español: 'es', es: 'es', portugues: 'pt', portugués: 'pt', pt: 'pt',
    frances: 'fr', francés: 'fr', fr: 'fr', italiano: 'it', it: 'it', aleman: 'de', alemán: 'de', de: 'de', japones: 'ja', japonés: 'ja', ja: 'ja',
    coreano: 'ko', ko: 'ko', chino: 'zh-CN', zh: 'zh-CN', ruso: 'ru', ru: 'ru', arabe: 'ar', árabe: 'ar', ar: 'ar',
};

export async function traducir(texto: string, a: string, senal: AbortSignal): Promise<string> {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(a)}&dt=t&q=${encodeURIComponent(texto.slice(0, 1500))}`;
    const j = await traerJson<[[string, string][]]>(url, senal);
    return j[0].map((p) => p[0]).join('').trim();
}

export async function ejecutar(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    const arg = ctx.args.join(' ').trim();

    if (c === 'ia' || c === 'asuna' || c === 'gpt') {
        const pregunta = arg || ctx.citado?.texto;
        if (!pregunta) return ctx.responder(`🧠 Pregúntame lo que quieras. Ej: *${P(ctx)}ia ¿por qué el cielo es azul?*`);
        const mem = recuerdosDe(ctx).map((r) => `- ${r.t}`).join('\n');
        const sistema = persona() + (mem ? `\n\nCosas que el grupo te pidió recordar:\n${mem}` : '') + `\nQuien pregunta se llama ${ctx.nombre || 'alguien'}.`;
        return conIA(ctx, sistema, pregunta + (arg && ctx.citado?.texto ? `\n\n(Mensaje respondido: "${ctx.citado.texto.slice(0, 800)}")` : ''));
    }

    if (c === 'resumen') {
        const msgs = ctx.recientes();
        if (msgs.length < 5) return ctx.responder('📭 Aún no hay suficientes mensajes recientes para resumir.');
        const chat = msgs.map((m) => `${m.n}: ${m.t}`).join('\n');
        return conIA(ctx, persona() + ' Resume conversaciones de grupo en 3 a 6 viñetas: de qué se habló y quién dijo qué de importante.', `Resume esta conversación:\n\n${chat}`);
    }

    if (c === 'roast') {
        const quien = ctx.menciones[0] ?? ctx.citado?.remitente ?? ctx.remitente;
        const dato = ctx.args.filter((w) => !w.startsWith('@')).join(' ').slice(0, 200);
        await ctx.reaccionar('🔥');
        try {
            const t = await preguntarIA(persona() + ' Haces "roasts": burlas cortas y graciosas, en buena onda, SIN groserías, sin insultar el físico, raza, religión ni orientación. Máximo 4 líneas.',
                `Haz un roast a una persona${dato ? ` (dato: ${dato})` : ''}. Escribe "{X}" donde va su nombre.`, ctx.senal, 400);
            return ctx.responder(`🔥 ${t.replaceAll('{X}', arroba(quien))}`, [quien]);
        } catch (e) { return ctx.responder(explicarErrorIA(e)); }
    }

    if (c === 'historia') {
        const h = historias.get(ctx.chat);
        if (arg.toLowerCase() === 'fin') {
            if (!h) return ctx.responder('📖 No hay historia en curso.');
            historias.delete(ctx.chat);
            return conIA(ctx, persona() + ' Escribes el final de cuentos colaborativos.', `Escribe un final corto (5 líneas) para esta historia:\n\n${h.partes.join('\n')}`);
        }
        if (!arg) return ctx.responder(`📖 *Historia entre todos*\nEscribe *${P(ctx)}historia [lo que pasa]* y yo continúo. Termina con *${P(ctx)}historia fin*.${h ? `\n\n*Hasta ahora:*\n${h.partes.slice(-4).join('\n')}` : ''}`);
        const actual = h && h.hasta > Date.now() ? h : { partes: [], hasta: 0 };
        actual.partes.push(`${ctx.nombre || 'Alguien'}: ${arg.slice(0, 300)}`);
        actual.hasta = Date.now() + 2 * 60 * 60_000;
        await ctx.reaccionar('📖');
        try {
            const sigue = await preguntarIA(persona() + ' Continúas cuentos colaborativos con 2 o 3 frases y dejas un gancho para que otro siga. Sin títulos.',
                `Historia hasta ahora:\n${actual.partes.join('\n')}\n\nContinúa.`, ctx.senal, 400);
            actual.partes.push(`Asuna: ${sigue}`);
            if (actual.partes.length > 40) actual.partes.splice(0, actual.partes.length - 40);
            historias.set(ctx.chat, actual);
            if (historias.size > 2000) historias.delete(historias.keys().next().value!);
            return ctx.responder(`📖 ${sigue}`);
        } catch (e) { return ctx.responder(explicarErrorIA(e)); }
    }

    if (c === 'traducir' || c === 'tr') {
        const [a0 = '', ...resto] = ctx.args;
        const destino = IDIOMAS[a0.toLowerCase()];
        const texto = (destino ? resto.join(' ') : arg).trim() || ctx.citado?.texto || '';
        if (!texto) return ctx.responder(`🌍 Ej: *${P(ctx)}traducir ingles hola amigos* o responde un mensaje con *${P(ctx)}traducir*.`);
        try {
            return ctx.responder(`🌍 ${await traducir(texto, destino ?? 'es', ctx.senal)}`);
        } catch { return ctx.responder('😵 El traductor no respondió. Intenta en un rato.'); }
    }

    if (c === 'imaginar') {
        if (!arg) return ctx.responder(`🎨 Describe la imagen. Ej: *${P(ctx)}imaginar un gato astronauta*`);
        await ctx.reaccionar('🎨');
        try {
            // Se traduce al inglés: el generador entiende mejor.
            const en = await traducir(arg, 'en', ctx.senal).catch(() => arg);
            const img = await traer(`https://image.pollinations.ai/prompt/${encodeURIComponent(en.slice(0, 300))}?width=768&height=768&nologo=true&safe=true`, ctx.senal, 6 * 1024 * 1024);
            return ctx.enviar({ image: img, caption: `🎨 *${arg.slice(0, 100)}*` });
        } catch { return ctx.responder('😵 No pude crear la imagen ahora. Intenta en un rato.'); }
    }
}
