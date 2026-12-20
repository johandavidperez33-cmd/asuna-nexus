import type { Contexto } from '../runtime.ts';
import { ajuste } from '../../core/ajustes.ts';

export async function ejecutar(ctx: Contexto): Promise<void> {
    // Si el Owner lo pidió desde la app, #code solo funciona en los grupos marcados con 🤖.
    if (ajuste<boolean>('subbots.soloGrupos') && !ctx.esOwner) {
        const permitido = ctx.esGrupo && ctx.db.grupo(ctx.chat)?.ajustes.code === true;
        if (!permitido) return ctx.responder('🤖 Aquí no se pueden crear sub-bots. Pídelo en el grupo oficial del bot.');
    }
    // Se vincula el número de quien escribe; el Owner puede indicar otro.
    // WhatsApp a veces oculta el teléfono (id "@lid"): con ese número el código nunca vincularía,
    // así que se le pide a la persona que escriba su número.
    const oculto = ctx.remitente.endsWith('@lid') && ctx.numero === ctx.remitente.split('@')[0]!.split(':')[0];
    const numero = (ctx.esOwner || oculto) && ctx.args[0] ? ctx.args.join('').replace(/\D/g, '') : ctx.numero;
    if (oculto && !ctx.args[0]) {
        ctx.perdonarEspera?.();
        return ctx.responder(`📵 WhatsApp no me deja ver tu número.\n✍️ Escribe *${ctx.prefijo}code* y tu número con código de país, así:\n*${ctx.prefijo}code 573001234567*`);
    }
    await ctx.reaccionar('⏳');
    try {
        const { codigo } = await ctx.servicios.crearSubbot(numero, ctx.remitente);
        const instrucciones =
            '╭─── 🌹 *SUB-BOT* 🌹 ───╮\n' +
            '│ 1️⃣ Toca *Copiar código* 👇\n' +
            '│ 2️⃣ WhatsApp → ⋮ → *Dispositivos vinculados*\n' +
            '│ 3️⃣ *Vincular un dispositivo*\n' +
            '│ 4️⃣ *Vincular con número de teléfono*\n' +
            '│ 5️⃣ Pega el código y listo ✅\n' +
            '╰──── ⏳ vence en 1 min ────╯';
        try {
            await ctx.enviar({ interactive: { body: instrucciones, footer: '🌹 Asuna Nexus', nativeFlow: { buttons: [{ type: 'cta_copy', text: '📋 Copiar código', code: codigo }] } } });
        } catch {
            await ctx.responder(instrucciones.replace('Toca *Copiar código* 👇', 'Mantén presionado el código de abajo y cópialo'));
        }
        // El código solo, en su propio mensaje: fácil de copiar aunque el botón no se vea.
        await ctx.responder(codigo);
        await ctx.reaccionar('✅');
    } catch (e) {
        await ctx.responder(`❌ ${(e as Error).message}`);
    }
}
