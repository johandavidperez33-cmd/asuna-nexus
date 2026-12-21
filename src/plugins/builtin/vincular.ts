import type { Contexto } from '../runtime.ts';
import { ajuste } from '../../core/ajustes.ts';
import { turnos } from '../../cliente/vincular.ts';

/** #vincular 123456: lo manda la página asunabot.com/vincular ya escrito. El código sale en la página, no aquí. */
export async function ejecutar(ctx: Contexto): Promise<void> {
    const t = turnos();
    if (!t || !ajuste<boolean>('subbots.pagina')) return ctx.responder('🔗 Vincular desde la página está apagado por ahora.');
    if (ctx.sesionId !== 'principal' || ctx.esGrupo) return ctx.responder('🔗 Manda este mensaje al *privado del bot oficial*. Empieza en https://asunabot.com/vincular');
    const clave = ctx.args[0] ?? '';
    if (!/^\d{6}$/.test(clave)) return ctx.responder('🔗 Para vincular tu bot entra a https://asunabot.com/vincular');
    if (!/^[1-9]\d{7,14}$/.test(ctx.numero)) return ctx.responder('🔒 WhatsApp tiene oculto tu número (usas nombre de usuario) y no puedo confirmar que es tuyo. Avísale al administrador del bot.');
    await ctx.reaccionar('⏳').catch(() => {});
    if (!await t.confirmar(clave, ctx.numero, ctx.remitente)) return ctx.responder('⌛ Ese turno venció o ya se usó. Empieza de nuevo en https://asunabot.com/vincular');
    await ctx.responder('✅ Número confirmado. *Vuelve a la página* para ver tu código.\n🔐 No se lo compartas a nadie.');
}
