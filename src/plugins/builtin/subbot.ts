import { pedirReenvio } from '../../cliente/entrega.ts';
import { cuenta } from '../../cliente/cuentas.ts';
import type { Contexto } from '../runtime.ts';
import { ajuste } from '../../core/ajustes.ts';
import { turnos } from '../../cliente/vincular.ts';

/** Sub-bots de quien escribe: los que creó (dueño) o el que usa su mismo número. El Owner los maneja todos. */
export function misSubbots(ctx: Contexto): { id: string; numero: string; estado: string }[] {
    return ctx.servicios.control.subbotsDe([...new Set([ctx.numero, ctx.remitente.split('@')[0]!.split(':')[0]!].filter(Boolean))]);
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

/** Manda el código con sus pasos, y otra vez solo, para copiarlo fácil aunque el botón no se vea. */
async function darCodigo(codigo: string, entregar: (c: Record<string, unknown>) => Promise<void>): Promise<void> {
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
}

/** Número que la persona escribe (con +, espacios o guiones). Un celular de Colombia sin el 57 también vale. */
export function leerNumero(texto: string): string {
    if (!/^[+\d][\d\s().-]{6,24}$/.test(texto.trim())) return '';
    const n = texto.replace(/\D/g, '').replace(/^00/, '');
    const completo = /^3\d{9}$/.test(n) ? '57' + n : n;
    return /^[1-9]\d{7,14}$/.test(completo) ? completo : '';
}

/** Mensaje para quien tiene el número oculto: que lo escriba junto al comando, con un ejemplo. */
function pedirEscribirNumero(ctx: Contexto): Promise<void> {
    return ctx.responder(`🔒 *Tu número está oculto*\n\nWhatsApp no me deja verlo, así que escríbelo tú al lado del comando, con el código de país (Colombia = *57*):\n\n📝 Ejemplo: *${ctx.prefijo}code 573001234567*`);
}

/** Pide el código para un número escrito. Respeta los límites y el aviso de "ese número ya tuvo un bot". */
async function pedirCodigoEscrito(ctx: Contexto, numero: string): Promise<void> {
    const t = turnos();
    if (!t) return ctx.responder('No puedo generar códigos ahora mismo. Intenta en un rato.');
    await ctx.reaccionar('⏳').catch(() => {});
    const r = t.directo(numero);
    if ('motivo' in r) { await ctx.reaccionar('❌').catch(() => {}); return ctx.responder(`⚠️ ${r.motivo}`); }
    for (const fin = Date.now() + 75_000; Date.now() < fin;) {
        const e = t.estado(r.ticket);
        if (e?.codigo) { await darCodigo(e.codigo, ctx.enviar); await ctx.reaccionar('✅').catch(() => {}); return; }
        if (!e || e.fase === 'error') { await ctx.reaccionar('❌').catch(() => {}); return ctx.responder(`⚠️ ${e?.motivo ?? 'No se pudo generar el código. Intenta otra vez.'}`); }
        await new Promise((ok) => setTimeout(ok, 300));
    }
    await ctx.reaccionar('❌').catch(() => {});
    return ctx.responder('⚠️ WhatsApp tardó en responder. Intenta otra vez en un minuto.');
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

    // Número oculto (la persona usa @usuario): WhatsApp no da el teléfono. Que lo escriba: #code 573001234567
    if (!ctx.esOwner && !ctx.numero) {
        const escrito = leerNumero(ctx.args.join(' '));
        return escrito ? pedirCodigoEscrito(ctx, escrito) : pedirEscribirNumero(ctx);
    }

    const numero = ctx.esOwner && ctx.args[0] ? ctx.args.join('').replace(/^\+/, '') : ctx.numero;
    if (!numero) return pedirEscribirNumero(ctx);
    if (!/^[1-9]\d{7,14}$/.test(numero)) return ctx.responder('Usa el número con código de país y solo dígitos.');
    if (numero !== ctx.numero) return ctx.responder('El titular debe confirmar enviando #code desde su propia cuenta.');
    const entregar = async (contenido: Record<string, unknown>) => {
        if (ctx.esGrupo && !habilitado()) throw new Error('Grupo deshabilitado');
        await ctx.enviar(contenido);
    };
    await ctx.reaccionar('⏳').catch(() => {});
    let generado = false;
    try {
        const { codigo } = await ctx.servicios.crearSubbot(numero, ctx.remitente.endsWith('@lid') ? numero + '@s.whatsapp.net' : ctx.remitente);
        generado = true;
        await darCodigo(codigo, entregar);
        await ctx.reaccionar('✅').catch(() => {});
    } catch (error) {
        const motivo = error instanceof Error && 'codigo' in error ? error.codigo : '';
        if (motivo === 'ya_vinculado') {
            const sesion = ctx.db.sesionPorNumero(numero);
            if (sesion && cuenta(ctx.db, sesion.id)?.fase === 'pendiente') {
                pedirReenvio(ctx.db, numero);
                return ctx.responder('💜 Tu número ya está vinculado. Busca la app y los pasos en *tu propio chat* de WhatsApp (el que tienes contigo).');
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
