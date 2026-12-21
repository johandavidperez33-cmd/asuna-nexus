import type { Contexto } from '../runtime.ts';
import { ajuste } from '../../core/ajustes.ts';

/** Sub-bots de quien escribe: los que creó (dueño) o el que usa su mismo número. El Owner los maneja todos. */
export function misSubbots(ctx: Contexto): { id: string; numero: string; estado: string }[] {
    const yo = new Set([ctx.numero, ctx.remitente.split('@')[0]!.split(':')[0]!].filter(Boolean));
    return ctx.servicios.control.sesiones().filter((s) => s.tipo === 'subbot'
        && (yo.has(s.numero) || yo.has(s.id.replace(/\D/g, '')) || yo.has(s.dueno.split('@')[0]!.split(':')[0]!) || yo.has(s.dueno.replace(/\D/g, ''))));
}

const APAGAR = ['off', 'apagar', 'apagado', 'stop'];
const PRENDER = ['on', 'prender', 'encender', 'start'];

/** #subbot off / on: apaga o prende TU sub-bot en todos lados (el Owner: todos con #apagarsub). */
async function apagarPrender(ctx: Contexto, prender: boolean): Promise<void> {
    const mios = misSubbots(ctx);
    if (!mios.length) {
        return ctx.responder(ctx.esOwner
            ? `🤖 No tienes sub-bot propio. Para apagar los de otros: *${ctx.prefijo}subbots* y luego *${ctx.prefijo}apagarsub [nº]*.`
            : `🤖 No encontré un sub-bot tuyo. Créalo con *${ctx.prefijo}code*.`);
    }
    const lista = mios.map((s) => '+' + (s.numero || s.id.replace(/\D/g, ''))).join(', ');
    const ids = mios.map((s) => s.id);
    // En un grupo: solo en ESE grupo. En privado (o con "todo"): en todos lados.
    const todo = !ctx.esGrupo || ['todo', 'todos', 'global'].includes((ctx.args[1] ?? '').toLowerCase());
    if (prender) {
        // Prender deshace las dos cosas: la pausa total y el apagado en este grupo
        for (const id of ids) ctx.servicios.control.configSesion(id, { modo: 'publico' }, `dueno:${ctx.numero}`);
        if (ctx.esGrupo) ctx.db.cambiarDato<string[], void>('suboff', ctx.chat, [], (l) => { for (const id of ids) { const i = l.indexOf(id); if (i >= 0) l.splice(i, 1); } });
        return ctx.responder(`✅ Tu sub-bot (${lista}) está *encendido*.`);
    }
    if (todo) {
        for (const id of ids) ctx.servicios.control.configSesion(id, { modo: 'pausa' }, `dueno:${ctx.numero}`);
        return ctx.responder(`😴 Tu sub-bot (${lista}) está *apagado en todos lados*. Préndelo con *${ctx.prefijo}subbot on*.`);
    }
    ctx.db.cambiarDato<string[], void>('suboff', ctx.chat, [], (l) => { for (const id of ids) if (!l.includes(id)) l.push(id); });
    return ctx.responder(`😴 Tu sub-bot (${lista}) ya no responde *en este grupo*. En los demás sigue normal.\n`
        + `Préndelo aquí con *${ctx.prefijo}subbot on*. Para apagarlo en todos lados: *${ctx.prefijo}subbot off todo*.`);
}

export async function ejecutar(ctx: Contexto): Promise<void> {
    const op = (ctx.args[0] ?? '').toLowerCase();
    if (APAGAR.includes(op)) return apagarPrender(ctx, false);
    if (PRENDER.includes(op)) return apagarPrender(ctx, true);
    // Si el Owner lo pidió desde la app, #code solo funciona en los grupos marcados con 🤖.
    if (ajuste<boolean>('subbots.soloGrupos') && !ctx.esOwner) {
        const permitido = ctx.esGrupo && ctx.db.grupo(ctx.chat)?.ajustes.code === true;
        if (!permitido) return ctx.responder('🤖 Aquí no se pueden crear sub-bots. Pídelo en el grupo oficial del bot.');
    }
    if (ctx.sesionId !== 'principal') return ctx.responder('Solicita la vinculación al bot oficial.');

    const numero = ctx.esOwner && ctx.args[0] ? ctx.args.join('').replace(/^\+/, '') : ctx.numero;
    if (!numero) return ctx.responder(ctx.esGrupo && !ajuste<boolean>('subbots.soloGrupos')
        ? 'WhatsApp no mostró tu teléfono. Prueba #code en privado con el bot. Evita publicar tu número en el grupo.'
        : 'No pude verificar tu teléfono. Pide ayuda al administrador por privado.');
    if (!/^[1-9]\d{7,14}$/.test(numero)) return ctx.responder('Usa el número con código de país y solo dígitos.');
    if (numero !== ctx.numero) return ctx.responder('El titular debe confirmar enviando #code desde su propia cuenta.');
    const privado = (contenido: Record<string, unknown>) => ctx.enviarA(numero + '@s.whatsapp.net', contenido);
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
            await privado({ interactive: { body: instrucciones, footer: '🌹 Asuna Nexus', nativeFlow: { buttons: [{ type: 'cta_copy', text: '📋 Copiar código', code: codigo }] } } });
        } catch {
            await privado({ text: instrucciones.replace('Toca *Copiar código* 👇', 'Mantén presionado el código de abajo y cópialo') });
        }
        // El código solo, en su propio mensaje: fácil de copiar aunque el botón no se vea.
        await privado({ text: codigo });
        if (ctx.esGrupo) await ctx.responder('Revisa tu chat privado con el bot oficial.');
        await ctx.reaccionar('✅');
    } catch {
        await ctx.responder('No se pudo completar la solicitud. Inténtalo por privado.');
    }
}
