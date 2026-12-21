// Comandos de administración: admins del grupo, Owner y dueños de sub-bot.
// Las acciones sobre el grupo (sacar, dar admin, cerrar…) necesitan que el BOT sea admin del grupo.

import type { Contexto } from '../runtime.ts';
import { decorar } from '../../messages/estilo.ts';
import { arroba, dinero } from '../lib/comun.ts';

const P = (ctx: Contexto) => ctx.prefijo;
const MAX_ADVERTENCIAS = 3;

/** A quién va dirigido: mencionado con @, mensaje respondido o número escrito. */
function objetivos(ctx: Contexto): string[] {
    if (ctx.menciones.length) return ctx.menciones;
    if (ctx.citado?.remitente) return [ctx.citado.remitente];
    const num = ctx.args.join('').replace(/\D/g, '');
    return num.length >= 8 ? [`${num}@s.whatsapp.net`] : [];
}

const SIN_ADMIN = '⚠️ Para eso necesito ser *admin* del grupo. Dame admin e intenta otra vez.';
const MOTIVOS: Record<string, string> = {
    '401': 'me tiene bloqueado', '403': 'su privacidad no lo permite: mándale el link', '404': 'no está en el grupo (o no tiene WhatsApp)',
    '406': 'WhatsApp no lo permite', '408': 'salió hace poco: mándale el link', '409': 'ya está en el grupo', '419': 'el grupo está lleno',
};

/** Hace la acción y cuenta lo que pasó de verdad (WhatsApp a veces dice "no" sin dar error). */
async function accion(ctx: Contexto, fn: () => Promise<unknown>, ok: string, menciones: string[] = []): Promise<void> {
    if (await ctx.grupo.soyAdmin() === false) return ctx.responder(SIN_ADMIN);
    let r: unknown;
    try {
        r = await fn();
    } catch {
        return ctx.responder('⚠️ WhatsApp no me dejó. ¿Soy *admin* del grupo?');
    }
    const fallos = Array.isArray(r) ? r.map((c, i) => [String(c), menciones[i]] as const).filter(([c]) => c !== '200') : [];
    if (!fallos.length) return ctx.responder(ok, menciones);
    const detalle = fallos.map(([c, j]) => `${j ? arroba(j) + ': ' : ''}${MOTIVOS[c] ?? 'WhatsApp no me dejó'}`);
    await ctx.responder(detalle.length === 1 ? `⚠️ No se pudo. ${detalle[0]}.` : `⚠️ *No se pudo con ${detalle.length}*\n\n${detalle.map((d) => '• ' + d).join('\n')}`, menciones);
}

const encendido = (a: string | undefined) => (a === 'on' || a === 'si' || a === 'sí' ? true : a === 'off' || a === 'no' ? false : null);

// ── Admins del grupo ───────────────────────────────────────────
async function deGrupo(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    const arg = ctx.args.join(' ').trim();
    const g = ctx.grupo;
    switch (c) {
        case 'kick': case 'sacar': case 'echar': {
            const l = objetivos(ctx);
            if (!l.length) return ctx.responder(`🚪 Uso: *${P(ctx)}kick @usuario* (o responde a su mensaje)`);
            return accion(ctx, () => g.participantes(l, 'remove'), `🚪 Fuera: ${l.map(arroba).join(', ')}`, l);
        }
        case 'add': case 'agregar': {
            const num = arg.replace(/\D/g, '');
            if (num.length < 8) return ctx.responder(`➕ Uso: *${P(ctx)}add 573001234567*`);
            return accion(ctx, () => g.participantes([`${num}@s.whatsapp.net`], 'add'), `➕ Agregué a ••${num.slice(-4)}.`);
        }
        case 'promote': case 'daradmin': {
            const l = objetivos(ctx);
            if (!l.length) return ctx.responder(`⭐ Uso: *${P(ctx)}promote @usuario*`);
            return accion(ctx, async () => { const r = await g.participantes(l, 'promote'); g.olvidarAdmins(); return r; }, `⭐ Ahora es admin: ${l.map(arroba).join(', ')}`, l);
        }
        case 'demote': case 'quitaradmin': {
            const l = objetivos(ctx);
            if (!l.length) return ctx.responder(`⬇️ Uso: *${P(ctx)}demote @usuario*`);
            return accion(ctx, async () => { const r = await g.participantes(l, 'demote'); g.olvidarAdmins(); return r; }, `⬇️ Ya no es admin: ${l.map(arroba).join(', ')}`, l);
        }
        case 'abrir': case 'open': return accion(ctx, () => g.ajuste('not_announcement'), '🔓 Grupo *abierto*: todos pueden escribir.');
        case 'cerrar': case 'close': return accion(ctx, () => g.ajuste('announcement'), '🔒 Grupo *cerrado*: solo los admins escriben.');
        case 'setname': case 'nombregrupo':
            if (!arg) return ctx.responder(`✏️ Uso: *${P(ctx)}setname Nuevo nombre*`);
            return accion(ctx, () => g.nombre(arg.slice(0, 100)), '✏️ Nombre del grupo cambiado.');
        case 'setdesc': case 'descripcion':
            if (!arg) return ctx.responder(`📝 Uso: *${P(ctx)}setdesc Nueva descripción*`);
            return accion(ctx, () => g.descripcion(arg.slice(0, 2000)), '📝 Descripción cambiada.');
        case 'link': case 'enlace': {
            try {
                const codigo = await g.link();
                return ctx.responder(codigo ? `🔗 https://chat.whatsapp.com/${codigo}` : '⚠️ No pude sacar el link.');
            } catch { return ctx.responder('⚠️ Para dar el link necesito ser *admin*.'); }
        }
        case 'revoke': case 'nuevolink':
            return accion(ctx, () => g.nuevoLink(), '♻️ Link anterior anulado. Pide el nuevo con *' + P(ctx) + 'link*.');
        case 'todos': case 'tagall': {
            const miembros = await ctx.participantes();
            return ctx.responder(`📢 *${arg || 'Atención todos'}*\n\n${miembros.map((j) => '• ' + arroba(j)).join('\n')}`, miembros);
        }
        case 'hidetag': case 'aviso': case 'n': {
            if (!arg && !ctx.citado) return ctx.responder(`📣 Uso: *${P(ctx)}hidetag mensaje* (avisa a todos sin mostrar la lista)`);
            return ctx.responder(arg || ctx.citado!.texto || '📣', await ctx.participantes());
        }
        case 'del': case 'borrar': {
            if (!ctx.citado?.id) return ctx.responder(`🗑️ Responde el mensaje que quieres borrar con *${P(ctx)}del*`);
            return accion(ctx, () => g.borrar(ctx.citado!.id, ctx.citado!.crudo || ctx.citado!.remitente), '🗑️');
        }
        case 'warn': case 'advertir': {
            const [j] = objetivos(ctx);
            if (!j) return ctx.responder(`⚠️ Uso: *${P(ctx)}warn @usuario [motivo]*`);
            const n = ctx.db.cambiarDato<Record<string, number>, number>('advertencias', ctx.chat, {}, (m) => (m[j] = (m[j] ?? 0) + 1));
            if (n >= MAX_ADVERTENCIAS) {
                ctx.db.cambiarDato<Record<string, number>, void>('advertencias', ctx.chat, {}, (m) => { delete m[j]; });
                return accion(ctx, () => g.participantes([j], 'remove'), `🚫 ${arroba(j)} llegó a ${MAX_ADVERTENCIAS} advertencias: *fuera del grupo*.`, [j]);
            }
            return ctx.responder(`⚠️ ${arroba(j)} advertencia *${n}/${MAX_ADVERTENCIAS}*. A la ${MAX_ADVERTENCIAS}ª sale del grupo.`, [j]);
        }
        case 'unwarn': case 'quitaradv': {
            const [j] = objetivos(ctx);
            if (!j) return ctx.responder(`✅ Uso: *${P(ctx)}unwarn @usuario*`);
            const n = ctx.db.cambiarDato<Record<string, number>, number>('advertencias', ctx.chat, {}, (m) => { m[j] = Math.max(0, (m[j] ?? 0) - 1); if (!m[j]) delete m[j]; return m[j] ?? 0; });
            return ctx.responder(`✅ ${arroba(j)} ahora tiene *${n}/${MAX_ADVERTENCIAS}* advertencias.`, [j]);
        }
        case 'advertencias': {
            const m = ctx.db.dato<Record<string, number>>('advertencias', ctx.chat, {});
            const l = Object.entries(m);
            if (!l.length) return ctx.responder('😇 Nadie tiene advertencias en este grupo.');
            return ctx.responder('⚠️ *Advertencias*\n\n' + l.map(([j, n]) => `• ${arroba(j)}: ${n}/${MAX_ADVERTENCIAS}`).join('\n'), l.map(([j]) => j));
        }
        case 'mute': case 'silenciar': {
            const [j] = objetivos(ctx);
            if (!j) return ctx.responder(`🔇 Uso: *${P(ctx)}mute @usuario [minutos]* (borro lo que escriba; máx. 60)`);
            if (await g.soyAdmin() === false) return ctx.responder(SIN_ADMIN);
            const min = Math.min(60, Math.max(1, Number(ctx.args.find((a) => /^\d{1,3}$/.test(a))) || 10));
            ctx.silenciar(j, min * 60_000);
            return ctx.responder(`🔇 ${arroba(j)} silenciado *${min} min*: borro lo que escriba (necesito ser admin).`, [j]);
        }
        case 'unmute': {
            const [j] = objetivos(ctx);
            if (!j) return ctx.responder(`🔊 Uso: *${P(ctx)}unmute @usuario*`);
            ctx.silenciar(j, 0);
            return ctx.responder(`🔊 ${arroba(j)} ya puede escribir.`, [j]);
        }
        case 'antilink': {
            const a = ctx.args[0]?.toLowerCase();
            const modo = a === 'kick' ? 'kick' : encendido(a);
            if (modo === null) return ctx.responder(`🔗 Uso: *${P(ctx)}antilink on* (prohíbe todos los links), *${P(ctx)}antilink kick* (además saca al que lo mande) o *${P(ctx)}antilink off*`);
            ctx.db.guardarGrupo(ctx.chat, { ajustes: { antilink: modo || false } });
            return ctx.responder(modo === 'kick' ? '🔗 Antilink *con expulsión* activado.' : modo ? '🔗 Antilink activado: borro *todos* los links y advierto a quien los mande.' : '🔗 Antilink apagado.');
        }
        case 'bienvenida': case 'welcome': case 'despedida': {
            const clave = c === 'despedida' ? 'despedida' : 'bienvenida';
            const a = encendido(ctx.args[0]?.toLowerCase());
            if (a === null && !arg) return ctx.responder(`🌸 Uso: *${P(ctx)}${c} on*, *${P(ctx)}${c} off* o *${P(ctx)}${c} tu texto* (usa {usuario} y {grupo})`);
            const valor = a === null ? arg.slice(0, 600) : a;
            ctx.db.guardarGrupo(ctx.chat, { ajustes: { [clave]: valor } });
            return ctx.responder(valor ? `🌸 ${clave === 'bienvenida' ? 'Bienvenida' : 'Despedida'} activada${typeof valor === 'string' ? ' con tu texto' : ''}.` : `🌸 ${clave === 'bienvenida' ? 'Bienvenida' : 'Despedida'} apagada.`);
        }
        case 'bot': {
            const a = encendido(ctx.args[0]?.toLowerCase());
            if (a === null) return ctx.responder(`🤖 Uso: *${P(ctx)}bot off* (no respondo en este grupo) o *${P(ctx)}bot on*`);
            ctx.servicios.control.grupoActivo(ctx.chat, a, `admin:${ctx.numero}`);
            return ctx.responder(a ? '✅ Vuelvo a responder en este grupo.' : `😴 Ya no respondo en este grupo. Un admin me prende con *${P(ctx)}bot on*.`);
        }
        case '18on': case '18off': {
            const si = c === '18on';
            ctx.db.guardarGrupo(ctx.chat, { ajustes: { '18': si } });
            return ctx.responder(si
                ? `🔞 *+18 activado* en este grupo.\nCada persona debe confirmar una vez que es mayor de edad con *${P(ctx)}mayor18*. Apágalo con *${P(ctx)}18off*.`
                : '🔞 *+18 apagado* en este grupo.');
        }
        case 'mayor18': {
            if (ctx.args[0]?.toLowerCase() === 'no') { ctx.db.guardarDato('mayor18', ctx.remitente, false); return ctx.responder('🔞 Listo, ya no verás contenido +18.'); }
            ctx.db.guardarDato('mayor18', ctx.remitente, true);
            return ctx.responder('🔞 Confirmaste que eres *mayor de 18 años*. Puedes usar los +18 en grupos que los tengan activos.\n_Para quitarlo: *' + P(ctx) + 'mayor18 no*_');
        }
        case 'admins': {
            const l = await ctx.admins();
            return ctx.responder(`🛡️ *Admins del grupo*${arg ? `\n\n📣 ${arg}` : ''}\n\n${l.map((j) => '• ' + arroba(j)).join('\n')}`, l);
        }
    }
}

// ── Owner ──────────────────────────────────────────────────────
/** "2" = el sub-bot número 2 de #subbots; también acepta el id o el número de teléfono. */
function buscarSesion(ctx: Contexto, q: string | undefined): string | null {
    if (!q) return null;
    const subs = ctx.servicios.control.sesiones().filter((s) => s.tipo === 'subbot');
    if (/^\d{1,3}$/.test(q)) return subs[Number(q) - 1]?.id ?? null;
    if (q === 'principal') return 'principal';
    const d = q.replace(/\D/g, '');
    return subs.find((s) => s.id === q || (d.length >= 6 && s.numero.endsWith(d.slice(-10))))?.id
        ?? ctx.servicios.control.sesion(q)?.id ?? ctx.servicios.control.subbotsDe([d])[0]?.id ?? null;
}

const ESTADOS: Record<string, string> = { abierta: '🟢', conectando: '🟡', reconectando: '🟡', esperando_vinculo: '🔗', detenida: '⏸️' };

async function deOwner(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    const k = ctx.servicios.control;
    const actor = `owner:${ctx.numero}`;
    const arg = ctx.args.join(' ').trim();
    switch (c) {
        case 'subbots': case 'bots': {
            const subs = k.sesiones().filter((s) => s.tipo === 'subbot');
            if (!subs.length) return ctx.responder('🤖 No hay sub-bots todavía.');
            return ctx.responder(`🤖 *Sub-bots (${k.totalSubbots()})*${k.totalSubbots() > subs.length ? ` · muestro ${subs.length}, el resto en la app` : ''}\n\n` + subs.map((s, i) => `*${i + 1}.* ${ESTADOS[s.estado] ?? '🔴'} *${s.nombre ?? 'Sub-bot'}* · ••${(s.numero || '????').slice(-4)} · ${s.estado}`).join('\n')
                + `\n\n${P(ctx)}apagarsub [nº] · ${P(ctx)}prendersub [nº] · ${P(ctx)}borrarsub [nº]`);
        }
        case 'apagarsub': case 'prendersub': case 'borrarsub': case 'reiniciar': {
            if (c === 'apagarsub' && ctx.args[0] === 'todos') {
                const ids = ctx.db.idsSubbotsActivos();
                for (const [i, id] of ids.entries()) {
                    await k.accionSesion(id, 'detener', actor);
                    if (i % 100 === 99) await new Promise((r) => setImmediate(r)); // sin frenar a los demás
                }
                return ctx.responder(`⏸️ Apagué *${ids.length}* sub-bots.`);
            }
            const id = c === 'reiniciar' && !ctx.args[0] ? ctx.sesionId : buscarSesion(ctx, ctx.args[0]);
            if (!id) return ctx.responder(`🤖 Uso: *${P(ctx)}${c} [nº de ${P(ctx)}subbots]*`);
            if (c === 'borrarsub' && ctx.args[1] !== 'confirmar') return ctx.responder(`🗑️ Esto borra el sub-bot y su sesión. Para confirmar: *${P(ctx)}borrarsub ${ctx.args[0]} confirmar*`);
            const op = c === 'apagarsub' ? 'detener' : c === 'borrarsub' ? 'borrar' : 'reiniciar';
            try {
                await k.accionSesion(id, op, actor);
                return ctx.responder(op === 'detener' ? '⏸️ Sub-bot apagado.' : op === 'borrar' ? '🗑️ Sub-bot borrado.' : '🔄 Reiniciando…');
            } catch (e) { return ctx.responder('⚠️ ' + (e as Error).message); }
        }
        case 'modo': {
            const m = ctx.args[0]?.toLowerCase();
            if (!m) return ctx.responder(`🚶 Uso: *${P(ctx)}modo publico|privado|grupos|chats|pausa* (cómo camina este bot)`);
            const r = k.configSesion(ctx.sesionId, { modo: m.replace('público', 'publico') }, actor);
            return ctx.responder(r.ok ? `🚶 Modo de este bot: *${m}*` : '⚠️ ' + r.error);
        }
        case 'prefijo': {
            const r = k.configSesion(ctx.sesionId, { prefijo: ctx.args[0] ?? '' }, actor);
            return ctx.responder(r.ok ? (ctx.args[0] ? `✏️ Prefijo de este bot: *${ctx.args[0]}*` : '✏️ Prefijo normal otra vez.') : '⚠️ ' + r.error);
        }
        case 'bloquear': case 'block': case 'desbloquear': case 'unblock': {
            const [j] = objetivos(ctx);
            if (!j) return ctx.responder(`🚫 Uso: *${P(ctx)}${c} @usuario* (o el número)`);
            const activo = c === 'desbloquear' || c === 'unblock';
            k.bloquear(j, activo, actor);
            return ctx.responder(activo ? `✅ ${arroba(j)} puede volver a usar el bot.` : `🚫 ${arroba(j)} ya no puede usar el bot.`, [j]);
        }
        case 'addmoney': case 'quitar': {
            const [j] = objetivos(ctx);
            const txt = (ctx.args.filter((a) => !a.startsWith('@')).pop() ?? '').toLowerCase().replace(/[.,$]/g, '');
            const cantidad = ['max', 'infinito', '∞'].includes(txt) ? Number.MAX_VALUE : /^\d+$/.test(txt) ? Number(txt) : 0;
            if (!j || !cantidad || (ctx.menciones.length === 0 && !ctx.citado)) return ctx.responder(`💵 Uso: *${P(ctx)}${c} @usuario 5000* (o *max* para infinito)`);
            const r = k.darDinero(j, c === 'quitar' ? -cantidad : cantidad, actor);
            return ctx.responder(r ? `💵 Listo. ${arroba(j)} tiene *${dinero(r.monedas)}*` : '⚠️ No tiene tanto para quitar.', [j]);
        }
        case 'difundir': case 'bc': {
            if (!arg) return ctx.responder(`📡 Uso: *${P(ctx)}bc mensaje* (llega a todos los grupos de este bot)`);
            const grupos = k.gruposDeBot(ctx.sesionId);
            if (!grupos.length) return ctx.responder(`📡 No tengo grupos guardados. Toca *Sincronizar* en la app.`);
            await ctx.responder(`📡 Enviando a *${grupos.length}* grupos…`);
            let ok = 0;
            for (const g of grupos) {
                if (ctx.senal.aborted) break;
                try { await ctx.enviarA(g.jid, { text: decorar(`📡 *Aviso del Owner*\n\n${arg}`, 'Owner') }); ok++; } catch { /* sigue con el resto */ }
                await new Promise((r) => setTimeout(r, 1500)); // despacio: WhatsApp castiga los envíos masivos rápidos
            }
            return ctx.responder(`📡 Llegó a *${ok}/${grupos.length}* grupos.`);
        }
        case 'salir': case 'leave':
            if (!ctx.esGrupo) return ctx.responder('👋 Úsalo dentro del grupo del que quieres que salga.');
            await ctx.responder('👋 Adiós, me salgo del grupo.');
            return ctx.grupo.salir().catch(() => {});
        case 'apagarcmd': case 'prendercmd': {
            const nombre = (ctx.args[0] ?? '').replace(/^\W/, '').toLowerCase();
            const f = ctx.servicios.listarPlugins().find((p) => p.nombres.includes(nombre) || p.id === nombre);
            if (!f) return ctx.responder(`🧩 Uso: *${P(ctx)}${c} [comando]*`);
            if (f.id.startsWith('owner.')) return ctx.responder('🧩 Los comandos de Owner no se apagan.');
            k.activarPlugin(f.id, c === 'prendercmd', actor);
            return ctx.responder(c === 'prendercmd' ? `✅ *${P(ctx)}${nombre}* encendido.` : `⛔ *${P(ctx)}${nombre}* apagado para todos.`);
        }
        case 'pausasubs': {
            const a = encendido(ctx.args[0]?.toLowerCase());
            if (a === null) return ctx.responder(`⏸️ Uso: *${P(ctx)}pausasubs on* (ningún sub-bot responde) u *off*`);
            const r = k.ajuste('subbots.pausa', a, actor);
            return ctx.responder(r.ok ? (a ? '⏸️ Todos los sub-bots en pausa.' : '▶️ Sub-bots activos otra vez.') : '⚠️ ' + r.error);
        }
        case 'grupos': {
            const grupos = k.gruposDeBot(ctx.sesionId);
            if (!grupos.length) return ctx.responder('👥 No tengo grupos guardados. Toca *Sincronizar* en la app.');
            return ctx.responder(`👥 *Grupos de este bot (${grupos.length})*\n\n` + grupos.slice(0, 80).map((g, i) => `${i + 1}. ${g.nombre || g.jid}`).join('\n'));
        }
    }
}

// ── Dueños de sub-bot (manejan SU bot) ─────────────────────────
async function deDueno(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    const k = ctx.servicios.control;
    const s = k.sesion(ctx.sesionId);
    if (!s || s.tipo !== 'subbot') return ctx.responder('🤖 Esto se usa con un *sub-bot*. Crea el tuyo con *' + P(ctx) + 'code*.');
    const numBot = s.numero || ctx.sesionId.replace(/\D/g, '');
    const esDueno = ctx.esOwner || ctx.numero === numBot || (s.dueno && ctx.numero === s.dueno.replace(/\D/g, ''));
    if (!esDueno) return ctx.responder('🤖 Solo el *dueño* de este sub-bot puede hacer eso.');
    const actor = `dueno:${ctx.numero}`;
    switch (c) {
        case 'apagarbot': case 'offbot': case 'subbotoff': {
            const r = k.configSesion(ctx.sesionId, { modo: 'pausa' }, actor);
            return ctx.responder(r.ok ? `😴 Tu sub-bot está *apagado*: no responde a nadie. Préndelo con *${P(ctx)}prenderbot*.` : '⚠️ ' + r.error);
        }
        case 'prenderbot': case 'onbot': case 'subboton': {
            const r = k.configSesion(ctx.sesionId, { modo: 'publico' }, actor);
            return ctx.responder(r.ok ? '✅ Tu sub-bot está *encendido* otra vez.' : '⚠️ ' + r.error);
        }
        case 'modobot': {
            const m = ctx.args[0]?.toLowerCase().replace('público', 'publico');
            if (!m || !['publico', 'privado', 'grupos', 'chats'].includes(m)) return ctx.responder(`🚶 Uso: *${P(ctx)}modobot publico* (todos), *privado* (solo tú), *grupos* o *chats*`);
            const r = k.configSesion(ctx.sesionId, { modo: m }, actor);
            return ctx.responder(r.ok ? `🚶 Tu sub-bot ahora está en modo *${m}*.` : '⚠️ ' + r.error);
        }
        case 'prefijobot': {
            const r = k.configSesion(ctx.sesionId, { prefijo: ctx.args[0] ?? '' }, actor);
            return ctx.responder(r.ok ? (ctx.args[0] ? `✏️ Prefijo de tu sub-bot: *${ctx.args[0]}*` : '✏️ Prefijo normal otra vez.') : '⚠️ ' + r.error);
        }
        case 'mibot': {
            const cfg = k.verConfig(ctx.sesionId) ?? {};
            return ctx.responder(`🤖 *Tu sub-bot*\n\n📱 ••${numBot.slice(-4)}\n${ESTADOS[s.estado] ?? '🔴'} ${s.estado}\n🚶 Modo: *${String(cfg.modo ?? 'publico')}*\n✏️ Prefijo: *${String(cfg.prefijo || '#')}*\n\n`
                + `${P(ctx)}apagarbot · ${P(ctx)}prenderbot · ${P(ctx)}modobot · ${P(ctx)}prefijobot · ${P(ctx)}sub off (solo este grupo) · ${P(ctx)}desvincular`);
        }
        case 'desvincular': {
            if (ctx.args[0] !== 'confirmar') return ctx.responder(`⚠️ Esto desconecta tu sub-bot para siempre. Para confirmar: *${P(ctx)}desvincular confirmar*`);
            await ctx.responder('👋 Sub-bot desvinculado. Puedes volver a crearlo con *' + P(ctx) + 'code*.');
            await k.accionSesion(ctx.sesionId, 'borrar', actor).catch(() => {});
            return;
        }
    }
}

const DE_DUENO = new Set(['apagarbot', 'offbot', 'prenderbot', 'onbot', 'subboton', 'subbotoff', 'modobot', 'prefijobot', 'mibot', 'desvincular']);
const DE_OWNER = new Set(['subbots', 'bots', 'apagarsub', 'prendersub', 'borrarsub', 'reiniciar', 'modo', 'prefijo', 'bloquear', 'block', 'desbloquear', 'unblock',
    'addmoney', 'quitar', 'difundir', 'bc', 'salir', 'leave', 'apagarcmd', 'prendercmd', 'pausasubs', 'grupos']);

export async function ejecutar(ctx: Contexto): Promise<void> {
    if (DE_DUENO.has(ctx.comando)) return deDueno(ctx);
    if (DE_OWNER.has(ctx.comando)) return deOwner(ctx);
    return deGrupo(ctx);
}
