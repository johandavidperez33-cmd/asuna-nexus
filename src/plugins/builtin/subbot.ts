import { cuenta } from '../../cliente/cuentas.ts';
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
    // Solo el administrador puede habilitar la entrega visible en un grupo.
    const habilitado = () => {
        const grupo = ctx.db.grupo(ctx.chat);
        return grupo?.activo === 1 && grupo.ajustes.code === true;
    };
    if (ctx.esGrupo ? !habilitado() : ajuste<boolean>('subbots.soloGrupos') && !ctx.esOwner) {
        return ctx.responder('🤖 Aquí no se pueden crear sub-bots. Usa el grupo oficial habilitado con 🤖.');
    }
    if (ctx.sesionId !== 'principal') return ctx.responder('Solicita la vinculación al bot oficial.');

    const numero = ctx.esOwner && ctx.args[0] ? ctx.args.join('').replace(/^\+/, '') : ctx.numero;
    if (!numero) return ctx.responder('WhatsApp todavía no confirmó tu cuenta. No se generó ningún código.');
    if (!/^[1-9]\d{7,14}$/.test(numero)) return ctx.responder('Usa el número con código de país y solo dígitos.');
    if (numero !== ctx.numero) return ctx.responder('El titular debe confirmar enviando #code desde su propia cuenta.');
    const entregar = async (contenido: Record<string, unknown>) => {
        if (ctx.esGrupo && !habilitado()) throw new Error('Grupo deshabilitado');
        await ctx.enviar(contenido);
    };
    await ctx.reaccionar('⏳').catch(() => {});
    let generado = false;
    try {
        const { codigo } = await ctx.servicios.crearSubbot(numero, ctx.remitente);
        generado = true;
        const instrucciones =
            '╭─── 🌹 *SUB-BOT* 🌹 ───╮\n' +
            '│ 1️⃣ Toca *Copiar código* 👇\n' +
            '│ 2️⃣ WhatsApp → ⋮ → *Dispositivos vinculados*\n' +
            '│ 3️⃣ *Vincular un dispositivo*\n' +
            '│ 4️⃣ *Vincular con número de teléfono*\n' +
            '│ 5️⃣ Pega el código y listo ✅\n' +
            '╰──── ⏳ vence en 1 min ────╯';
        try {
            await entregar({ interactive: { body: instrucciones, footer: '🌹 Asuna Nexus', nativeFlow: { buttons: [{ type: 'cta_copy', text: '📋 Copiar código', code: codigo }] } } });
        } catch {
            await entregar({ text: instrucciones.replace('Toca *Copiar código* 👇', 'Mantén presionado el código de abajo y cópialo') });
        }
        // El código solo, en su propio mensaje: fácil de copiar aunque el botón no se vea.
        await entregar({ text: codigo });
        await ctx.reaccionar('✅').catch(() => {});
    } catch (error) {
        const motivo = error instanceof Error && 'codigo' in error ? error.codigo : '';
        if (motivo === 'ya_vinculado') {
            const sesion = ctx.db.sesionPorNumero(numero);
            const c = sesion && cuenta(ctx.db, sesion.id);
            if (sesion?.activa && sesion.tipo === 'subbot' && c?.fase === 'pendiente' &&
                c.numero === numero && c.dueno === sesion.dueno && !process.env.ASUNA_PRUEBA_ID) {
                const ahora = Date.now();
                const ultimo = ctx.db.dato<number>('reenvioCliente', sesion.id, 0);
                if (ahora - ultimo < 120_000) return ctx.responder('Tu cuenta ya está vinculada. Revisa el privado del bot.');
                ctx.db.guardarDato('reenvioCliente', sesion.id, ahora);
                try {
                    await ctx.enviarA(numero + '@s.whatsapp.net', {
                        text: '💜 Tu número ya está vinculado. Descarga Asuna.apk en https://asunabot.com/cliente/Asuna.apk o activa tu sub-bot en https://asunabot.com/cliente/\nNunca compartas tu PIN ni tus códigos.',
                    });
                } catch {
                    return ctx.responder('Tu cuenta ya está vinculada. Puedes activarla en https://asunabot.com/cliente/');
                }
                return ctx.responder('Tu cuenta ya está vinculada. Revisa el enlace de activación en el privado del bot.');
            }
            return ctx.responder('Tu cuenta ya está vinculada.');
        }
        if (motivo === 'sin_capacidad') return ctx.responder('El bot no tiene capacidad para otra vinculación en este momento.');
        if (motivo === 'sin_socket') return ctx.responder('La conexión sigue pendiente. Puedes volver a pedir #code aquí.');
        if (motivo === 'no_disponible') return ctx.responder('La sesión no está disponible. Pide al administrador que revise su estado.');
        if (generado) return ctx.responder('Se generó el código, pero falló el envío. Si no lo recibiste, vuelve a pedirlo en dos minutos.');
        await ctx.responder('No se pudo generar el código. Vuelve a pedir #code aquí. Si se repite, avisa al administrador.');
    }
}
