import type { Contexto } from '../runtime.ts';

export async function ejecutar(ctx: Contexto): Promise<void> {
    // Se vincula el número de quien escribe; el Owner puede indicar otro.
    const numero = ctx.esOwner && ctx.args[0] ? ctx.args[0].replace(/\D/g, '') : ctx.numero;
    await ctx.reaccionar('⏳');
    try {
        const { codigo } = await ctx.servicios.crearSubbot(numero, ctx.remitente);
        const bonito = codigo.length === 8 ? `${codigo.slice(0, 4)}-${codigo.slice(4)}` : codigo;
        await ctx.responder(
            `🤖 *Código para vincular tu sub-bot*\n\n*${bonito}*\n\n` +
            `1. En WhatsApp toca ⋮ → *Dispositivos vinculados* → *Vincular un dispositivo*.\n` +
            `2. Toca *Vincular con el número de teléfono* y escribe el código.\n\n_El código vence en unos minutos._`);
    } catch (e) {
        await ctx.responder(`❌ ${(e as Error).message}`);
    }
}
