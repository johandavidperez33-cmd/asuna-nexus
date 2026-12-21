// Utilidades sin internet: buscar comandos, dado, calculadora, elegir, bola 8, chistes, medidores, top 5,
// frases, horóscopo, recordatorios, reportes, notas, memoria del grupo, audios con palabra y #sub.
import type { Contexto } from '../runtime.ts';
import { arroba, azar, barajar, elegir, HORA, MIN, DIA, tiempo } from '../lib/comun.ts';

const P = (ctx: Contexto) => ctx.prefijo;
const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ── #buscar ──────────────────────────────────────────────────
function buscar(ctx: Contexto): Promise<void> {
    const q = sinTildes(ctx.args.join(' ')).split(/\s+/).filter((w) => w.length > 2);
    if (!q.length) return ctx.responder(`🔎 Dime qué quieres hacer. Ej: *${P(ctx)}buscar descargar música*`);
    const puntos = ctx.servicios.listarPlugins().filter((f) => f.permiso !== 'owner').map((f) => {
        const texto = sinTildes(`${f.nombres.join(' ')} ${f.descripcion} ${f.categoria}`);
        return { f, p: q.reduce((s, w) => s + (texto.includes(w) ? 1 : 0) + (f.nombres.some((n) => sinTildes(n).startsWith(w)) ? 2 : 0), 0) };
    }).filter((x) => x.p > 0).sort((a, b) => b.p - a.p).slice(0, 6);
    if (!puntos.length) return ctx.responder(`🤷 No encontré un comando para eso. Mira *${P(ctx)}menu*.`);
    return ctx.responder(`🔎 *Esto te puede servir:*\n\n${puntos.map(({ f }) => `• *${P(ctx)}${f.uso}*\n   ${f.descripcion}`).join('\n')}`);
}

// ── #calcular: analizador propio (sin eval) ──────────────────
export function calcular(expr: string): number {
    const s = expr.replace(/,/g, '.').replace(/[x×]/gi, '*').replace(/÷/g, '/').replace(/\s+/g, '');
    if (!s || s.length > 200 || /[^0-9.+\-*/%^()]/.test(s)) throw new Error('operación no válida');
    let i = 0;
    const ver = () => s[i];
    const num = (): number => {
        if (ver() === '(') { i++; const v = suma(); if (s[i++] !== ')') throw new Error('falta )'); return v; }
        if (ver() === '-') { i++; return -factor(); }
        if (ver() === '+') { i++; return factor(); }
        const m = /^\d*\.?\d+/.exec(s.slice(i));
        if (!m) throw new Error('número esperado');
        i += m[0].length;
        return Number(m[0]);
    };
    const factor = (): number => { const b = num(); if (ver() === '^') { i++; return b ** factor(); } return b; };
    const prod = (): number => {
        let v = factor();
        while (ver() === '*' || ver() === '/' || ver() === '%') {
            const op = s[i++]; const d = factor();
            v = op === '*' ? v * d : op === '/' ? v / d : v % d;
        }
        return v;
    };
    const suma = (): number => {
        let v = prod();
        while (ver() === '+' || ver() === '-') { const op = s[i++]; const d = prod(); v = op === '+' ? v + d : v - d; }
        return v;
    };
    const r = suma();
    if (i !== s.length || !Number.isFinite(r)) throw new Error('operación no válida');
    return r;
}

// ── Textos al azar ───────────────────────────────────────────
const BOLA8 = ['Sí, sin duda ✨', 'Todo indica que sí 👍', 'Pregunta más tarde 🌙', 'Mejor no te lo digo ahora 🤐', 'No cuentes con ello 🙅', 'Mis fuentes dicen que no ❌', 'Es muy probable 💫', 'Ni lo sueñes 😹', 'Puede ser… 🤔', 'Definitivamente 💯'];
const CHISTES = [
    '¿Qué le dice una iguana a su hermana gemela? Somos iguanitas 🦎',
    '¿Por qué el libro de matemáticas está triste? Porque tiene muchos problemas 📘',
    '—Doctor, veo bichos por todas partes. —¿Y ya fue al oculista? —No, solo bichos 🐛',
    '¿Cómo se despiden los químicos? Ácido un placer 🧪',
    '¿Qué hace una abeja en el gimnasio? ¡Zum-ba! 🐝',
    '—Mamá, ¿puedo ir a la fiesta? —¿Con quién? —Con-migo 😎',
    '¿Cuál es el café más peligroso del mundo? El ex-preso ☕',
    '¿Por qué los pájaros no usan Facebook? Porque ya tienen Twitter 🐦',
    '¿Qué le dijo el cero al ocho? Bonito cinturón 0️⃣',
    'Había un perro llamado Pegamento, se cayó y se pegó 🐶',
    '¿Cómo se dice pañuelo en japonés? Saka-moko 🤧',
    '¿Qué le dice un techo a otro? Techo de menos 🏠',
];
const FRASES = [
    '“No importa lo lento que vayas, siempre y cuando no te detengas.” — Confucio',
    '“Si no te gusta tu destino, no lo aceptes. Ten el valor de cambiarlo.” — Naruto',
    '“La vida no es fácil para ninguno. Hay que tener perseverancia.” — Marie Curie',
    '“Un sueño no se vuelve realidad por arte de magia: necesita sudor, determinación y trabajo.”',
    '“Los que no pueden abandonar nada nunca podrán cambiar nada.” — Armin, Attack on Titan',
    '“Haz de cada día tu obra maestra.” — John Wooden',
    '“Duele, pero puedes seguir adelante. Esa es la fuerza.” — Asuna, SAO',
    '“Lo que no te mata te hace más fuerte.” — Nietzsche',
    '“El mundo no es perfecto, pero está ahí para nosotros.” — Roy Mustang',
    '“Cree en ti, no en el tú que cree en ti, sino en el tú en quien yo creo.” — Kamina',
    '“La felicidad no es algo hecho. Viene de tus propias acciones.” — Dalái Lama',
    '“Caerse está permitido. Levantarse es obligatorio.”',
];
const SIGNOS = ['aries', 'tauro', 'geminis', 'cancer', 'leo', 'virgo', 'libra', 'escorpio', 'sagitario', 'capricornio', 'acuario', 'piscis'];
const EMOJI_SIGNO = ['♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓'];
const AMOR = ['alguien te piensa más de lo que crees 💞', 'cuida tus palabras con quien quieres 💬', 'un mensaje inesperado te sacará una sonrisa 💌', 'día ideal para perdonar 🤍', 'no persigas a quien no camina a tu lado 🚶'];
const DINERO = ['evita compras por impulso 💸', 'llega una oportunidad pequeña: aprovéchala 💰', 'ahorra hoy y sonríe mañana 🐷', 'un pago pendiente se resuelve 🧾', 'buen día para organizar cuentas 📊'];
const CONSEJO = ['toma agua y duerme bien 💧', 'habla menos y escucha más 👂', 'sal a caminar un rato 🌳', 'termina lo que empezaste ✅', 'regálate un descanso 😌'];

/** Lo mismo para todos el mismo día (horóscopo y medidores): número del 0 a n-1 según texto + fecha. */
function delDia(texto: string, n: number): number {
    const d = new Date(Date.now() - 5 * HORA).toISOString().slice(0, 10); // hora de Colombia
    let h = 2166136261;
    for (const c of texto + d) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return (h >>> 0) % n;
}

// ── #recordar ────────────────────────────────────────────────
interface Recordatorio { id: number; de: string; chat: string; texto: string; cuando: number; diario: boolean; menciones: string[] }
const recordatorios = new Map<number, { r: Recordatorio; t: NodeJS.Timeout }>();
let siguienteId = 1;
const MAX_POR_PERSONA = 10;

function programar(ctx: Contexto, r: Recordatorio): void {
    const espera = Math.max(1000, r.cuando - Date.now());
    const t = setTimeout(() => {
        recordatorios.delete(r.id);
        const de = r.menciones.length ? r.menciones.map(arroba).join(' ') : arroba(r.de);
        void ctx.enviarA(r.chat, { text: `⏰ *Recordatorio* para ${de}\n\n${r.texto}`, mentions: r.menciones.length ? r.menciones : [r.de] }).catch(() => {});
        if (r.diario) programar(ctx, { ...r, cuando: r.cuando + DIA });
    }, espera);
    t.unref();
    recordatorios.set(r.id, { r, t });
}

/** "10m", "2h", "1d" → ms; "8pm", "20:30" → próxima vez a esa hora (Colombia, UTC-5). */
export function leerCuando(s: string, ahora = Date.now()): number | null {
    const rel = /^(\d{1,4})(s|m|min|h|d)$/i.exec(s);
    if (rel) {
        const n = Number(rel[1]); const u = rel[2]!.toLowerCase();
        const ms = n * (u === 's' ? 1000 : u.startsWith('m') ? MIN : u === 'h' ? HORA : DIA);
        return ms >= 10_000 && ms <= 30 * DIA ? ahora + ms : null;
    }
    const abs = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(s);
    if (!abs) return null;
    let h = Number(abs[1]); const m = Number(abs[2] ?? 0); const ampm = abs[3]?.toLowerCase();
    if (!ampm && !abs[2]) return null;
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    if (h > 23 || m > 59) return null;
    const col = new Date(ahora - 5 * HORA);
    let t = Date.UTC(col.getUTCFullYear(), col.getUTCMonth(), col.getUTCDate(), h, m) + 5 * HORA;
    if (t <= ahora) t += DIA;
    return t;
}

async function recordar(ctx: Contexto): Promise<void> {
    const [a0 = '', ...resto] = ctx.args;
    const mios = [...recordatorios.values()].filter((x) => x.r.de === ctx.remitente && x.r.chat === ctx.chat);
    if (a0.toLowerCase() === 'lista') {
        if (!mios.length) return ctx.responder('📭 No tienes recordatorios aquí.');
        return ctx.responder(`⏰ *Tus recordatorios*\n\n${mios.map((x) => `*${x.r.id}.* ${x.r.texto.slice(0, 50)} — en ${tiempo(x.r.cuando - Date.now())}${x.r.diario ? ' (diario)' : ''}`).join('\n')}\n\nBorrar: *${P(ctx)}recordar borrar [nº]*`);
    }
    if (a0.toLowerCase() === 'borrar') {
        const x = recordatorios.get(Number(resto[0]));
        if (!x || x.r.de !== ctx.remitente) return ctx.responder('🔎 No encontré ese recordatorio.');
        clearTimeout(x.t); recordatorios.delete(x.r.id);
        return ctx.responder('🗑️ Recordatorio borrado.');
    }
    const cuando = leerCuando(a0);
    if (!cuando) return ctx.responder(`⏰ Uso: *${P(ctx)}recordar 10m sacar la ropa*\nTambién: *2h*, *1d*, *8pm*, *20:30*, *lista*.\nA una hora con alguien: *${P(ctx)}recordar 8pm @amigo diario tomar agua*`);
    if (mios.length >= MAX_POR_PERSONA) return ctx.responder(`📦 Máximo ${MAX_POR_PERSONA} recordatorios por persona.`);
    let palabras = resto.filter((w) => !w.startsWith('@'));
    const diario = palabras[0]?.toLowerCase() === 'diario';
    if (diario) palabras = palabras.slice(1);
    let menciones = ctx.menciones.slice(0, 10);
    if (palabras[0]?.toLowerCase() === '@todos' || resto.includes('@todos')) {
        if (!ctx.esAdmin && !(await ctx.admins()).includes(ctx.remitente)) return ctx.responder('🛡️ Solo los admins pueden avisar a *todos*.');
        menciones = await ctx.participantes();
    }
    const texto = palabras.join(' ').trim().slice(0, 300) || '¡Es la hora! ⏰';
    const r: Recordatorio = { id: siguienteId++, de: ctx.remitente, chat: ctx.chat, texto, cuando, diario, menciones };
    programar(ctx, r);
    await ctx.responder(`✅ Te aviso en *${tiempo(cuando - Date.now())}*${diario ? ' y luego cada día' : ''}.\n📝 ${texto}`);
}

// ── #memoria / #olvidame ─────────────────────────────────────
interface Recuerdo { de: string; t: string }
export const recuerdosDe = (ctx: Contexto) => ctx.db.dato<Recuerdo[]>('memoria', ctx.chat, []);

async function memoria(ctx: Contexto): Promise<void> {
    const txt = ctx.args.join(' ').replace(/^(agregar|recuerda( que)?)\s+/i, '').trim();
    if (ctx.args.length && /^(agregar|recuerda)/i.test(ctx.args[0]!)) {
        if (txt.length < 3) return ctx.responder(`🧠 Ej: *${P(ctx)}memoria recuerda que Ana cumple el 5 de mayo*`);
        ctx.db.cambiarDato<Recuerdo[], void>('memoria', ctx.chat, [], (l) => { l.push({ de: ctx.remitente, t: txt.slice(0, 200) }); if (l.length > 50) l.shift(); });
        return ctx.responder('🧠 Listo, lo recordaré. La IA lo tendrá en cuenta.');
    }
    const l = recuerdosDe(ctx);
    if (!l.length) return ctx.responder(`🧠 Aún no recuerdo nada de este chat.\nEnséñame: *${P(ctx)}memoria recuerda que …*`);
    await ctx.responder(`🧠 *Lo que recuerdo*\n\n${l.map((r, i) => `${i + 1}. ${r.t}`).join('\n')}\n\nBorrar lo tuyo: *${P(ctx)}olvidame*`);
}

async function olvidame(ctx: Contexto): Promise<void> {
    const n = ctx.db.cambiarDato<Recuerdo[], number>('memoria', ctx.chat, [], (l) => {
        const antes = l.length;
        const quedan = l.filter((r) => r.de !== ctx.remitente);
        l.splice(0, l.length, ...quedan);
        return antes - quedan.length;
    });
    await ctx.responder(n ? `🧹 Olvidé ${n} cosa(s) que me enseñaste.` : '🤷 No tenía nada tuyo guardado.');
}

// ── #nota ────────────────────────────────────────────────────
interface Nota { t: string; ok: boolean }
async function nota(ctx: Contexto): Promise<void> {
    const [a0 = '', a1] = ctx.args;
    const sub = a0.toLowerCase();
    if (sub === 'listo' || sub === 'borrar') {
        const i = Number(a1) - 1;
        const ok = ctx.db.cambiarDato<Nota[], boolean>('notas', ctx.chat, [], (l) => {
            if (!l[i]) return false;
            if (sub === 'listo') l[i]!.ok = !l[i]!.ok; else l.splice(i, 1);
            return true;
        });
        if (!ok) return ctx.responder('🔎 No existe esa nota.');
    } else if (sub === 'limpiar') {
        ctx.db.cambiarDato<Nota[], void>('notas', ctx.chat, [], (l) => { l.splice(0, l.length, ...l.filter((n) => !n.ok)); });
    } else if (ctx.args.length) {
        const n = ctx.db.cambiarDato<Nota[], number>('notas', ctx.chat, [], (l) => { if (l.length < 50) l.push({ t: ctx.args.join(' ').slice(0, 150), ok: false }); return l.length; });
        if (n >= 50) return ctx.responder('📦 Máximo 50 notas. Borra alguna.');
    }
    const l = ctx.db.dato<Nota[]>('notas', ctx.chat, []);
    if (!l.length) return ctx.responder(`📝 No hay notas.\nAgrega: *${P(ctx)}nota comprar pan*`);
    await ctx.responder(`📝 *Notas*\n\n${l.map((n, i) => `${n.ok ? '✅' : '⬜'} *${i + 1}.* ${n.t}`).join('\n')}\n\n*${P(ctx)}nota listo [nº]* · *${P(ctx)}nota borrar [nº]* · *${P(ctx)}nota limpiar*`);
}

// ── #guardaraudio / #audios / #borraraudio ───────────────────
async function audios(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    const palabra = ctx.args.join(' ').toLowerCase().trim().slice(0, 30);
    if (c === 'audios') {
        const l = ctx.db.dato<string[]>('audiosIdx', ctx.chat, []);
        return ctx.responder(l.length ? `🎙️ *Audios del grupo*\n\n${l.map((p) => `• ${p}`).join('\n')}\n\nEscribe la palabra (sin ${P(ctx)}) y la mando.` : '🎙️ No hay audios guardados.');
    }
    if (!ctx.esAdmin && !(await ctx.admins()).includes(ctx.remitente)) return ctx.responder('🛡️ Solo los admins pueden guardar o borrar audios.');
    if (!palabra) return ctx.responder(`🎙️ Uso: responde una nota de voz con *${P(ctx)}${c} [palabra]*`);
    if (c === 'borraraudio') {
        ctx.db.cambiarDato<string[], void>('audiosIdx', ctx.chat, [], (l) => { const i = l.indexOf(palabra); if (i >= 0) l.splice(i, 1); });
        ctx.db.borrarDato('audio', ctx.chat + '|' + palabra);
        return ctx.responder(`🗑️ Borré el audio de *${palabra}*.`);
    }
    const m = await ctx.medio();
    if (m?.tipo !== 'audio') return ctx.responder(`🎙️ Responde una *nota de voz* con *${P(ctx)}guardaraudio ${palabra}*`);
    if (m.datos.length > 700 * 1024) return ctx.responder('📦 Ese audio es muy largo (máx. ~1 minuto).');
    const n = ctx.db.cambiarDato<string[], number>('audiosIdx', ctx.chat, [], (l) => { if (!l.includes(palabra) && l.length < 30) l.push(palabra); return l.length; });
    if (n >= 30 && !ctx.db.dato<string[]>('audiosIdx', ctx.chat, []).includes(palabra)) return ctx.responder('📦 Máximo 30 audios por grupo.');
    ctx.db.guardarDato('audio', ctx.chat + '|' + palabra, m.datos.toString('base64'));
    await ctx.responder(`✅ Cuando alguien escriba *${palabra}*, mando ese audio. (Tarda hasta 1 min en activarse.)`);
}

// ── #reportar ────────────────────────────────────────────────
async function reportar(ctx: Contexto): Promise<void> {
    const quien = ctx.menciones[0] ?? ctx.citado?.remitente;
    const motivo = ctx.args.filter((w) => !w.startsWith('@')).join(' ').slice(0, 300);
    if (!quien || !motivo) return ctx.responder(`🚩 Uso: *${P(ctx)}reportar @usuario motivo*`);
    const admins = (await ctx.admins()).filter((a) => a !== quien);
    if (!admins.length) return ctx.responder('🤷 No pude ver los admins del grupo.');
    const aviso = `🚩 *Reporte privado*\n\n👤 Reportado: ${arroba(quien)}\n🗣️ Por: ${arroba(ctx.remitente)}\n📝 Motivo: ${motivo}\n💬 Grupo: ${ctx.chat}`;
    let enviados = 0;
    for (const a of admins.slice(0, 10)) {
        try { await ctx.enviarA(a, { text: aviso, mentions: [quien, ctx.remitente] }); enviados++; } catch { /* privado cerrado */ }
    }
    await ctx.reaccionar('✅');
    await ctx.enviarA(ctx.remitente, { text: enviados ? `✅ Avisé a ${enviados} admin(s) en privado.` : '😵 No pude escribirle a ningún admin.' }).catch(() => {});
}

// ── #sub on/off ──────────────────────────────────────────────
async function sub(ctx: Contexto): Promise<void> {
    const op = ctx.args[0]?.toLowerCase();
    if (op !== 'on' && op !== 'off') return ctx.responder(`🤖 Uso: *${P(ctx)}sub off* o *${P(ctx)}sub on* (apaga o prende tu sub-bot solo en este grupo).`);
    // El sub-bot que contestó si es el de quien escribe; si no (contestó otro bot), los sub-bots de quien escribe.
    const { misSubbots } = await import('./subbot.ts');
    const mios = misSubbots(ctx).map((s) => s.id);
    // El Owner, escrito a un sub-bot, apaga ese sub-bot; los demás apagan los suyos
    const ids = ctx.esOwner && ctx.sesionId !== 'principal' ? [ctx.sesionId] : mios;
    if (!ids.length) return ctx.responder(`🤖 No encontré un sub-bot tuyo. Créalo con *${P(ctx)}code*.`);
    ctx.db.cambiarDato<string[], void>('suboff', ctx.chat, [], (l) => {
        for (const id of ids) {
            const i = l.indexOf(id);
            if (op === 'off' && i < 0) l.push(id);
            if (op === 'on' && i >= 0) l.splice(i, 1);
        }
    });
    await ctx.responder(op === 'off' ? '😴 Tu sub-bot ya no responde en este grupo.' : '✅ Tu sub-bot vuelve a responder en este grupo.');
}

export async function ejecutar(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    const arg = ctx.args.join(' ').trim();
    switch (c) {
        case 'buscar': return buscar(ctx);
        case 'dado': {
            const caras = Math.min(100, Math.max(2, Number(ctx.args[0]) || 6));
            return ctx.responder(`🎲 Dado de ${caras} caras: *${azar(1, caras)}*`);
        }
        case 'calcular': case 'calc': {
            if (!arg) return ctx.responder(`🧮 Ej: *${P(ctx)}calcular (5+3)*2*`);
            try {
                const r = calcular(arg);
                return ctx.responder(`🧮 ${arg} = *${Number(r.toFixed(10)).toLocaleString('es-CO', { maximumFractionDigits: 10 })}*`);
            } catch { return ctx.responder('🧮 No entendí esa operación. Usa números y + - * / ^ % ( ).'); }
        }
        case 'elegir': {
            const ops = arg.split(/\s*[|,]\s*|\s+o\s+/).map((s) => s.trim()).filter(Boolean);
            if (ops.length < 2) return ctx.responder(`🤔 Ej: *${P(ctx)}elegir pizza | hamburguesa | sushi*`);
            return ctx.responder(`🤔 Elijo… *${elegir(ops)}*`);
        }
        case 'bola8': return ctx.responder(arg ? `🎱 *${arg}*\n\n${elegir(BOLA8)}` : `🎱 Hazme una pregunta. Ej: *${P(ctx)}bola8 ¿apruebo?*`);
        case 'chiste': return ctx.responder(`😂 ${elegir(CHISTES)}`);
        case 'frase': return ctx.responder(`💬 ${elegir(FRASES)}`);
        case 'simp': case 'otaku': case 'sigma': case 'gamer': {
            const quien = ctx.menciones[0] ?? ctx.citado?.remitente ?? ctx.remitente;
            const n = delDia(quien + c, 101);
            const barra = '█'.repeat(Math.round(n / 10)) + '░'.repeat(10 - Math.round(n / 10));
            const emoji = { simp: '🥺', otaku: '🎌', sigma: '🗿', gamer: '🎮' }[c];
            return ctx.responder(`📊 ${arroba(quien)} es *${n}% ${c}* ${emoji}\n${barra}`, [quien]);
        }
        case 'top5': {
            if (!ctx.esGrupo) return ctx.responder('👥 Solo en grupos.');
            const tema = arg || 'más activos';
            const gente = barajar(await ctx.participantes()).slice(0, 5);
            if (!gente.length) return ctx.responder('🤷 No pude ver los miembros.');
            const medallas = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣'];
            return ctx.responder(`🏆 *Top 5 ${tema}*\n\n${gente.map((j, i) => `${medallas[i]} ${arroba(j)}`).join('\n')}`, gente);
        }
        case 'horoscopo': {
            const i = SIGNOS.indexOf(sinTildes(arg).trim());
            if (i < 0) return ctx.responder(`✨ Escribe tu signo. Ej: *${P(ctx)}horoscopo leo*\n${SIGNOS.join(', ')}`);
            const s = SIGNOS[i]!;
            return ctx.responder(`${EMOJI_SIGNO[i]} *${s[0]!.toUpperCase() + s.slice(1)} hoy*\n\n💞 Amor: ${AMOR[delDia(s + 'a', AMOR.length)]}\n💰 Dinero: ${DINERO[delDia(s + 'd', DINERO.length)]}\n🍀 Consejo: ${CONSEJO[delDia(s + 'c', CONSEJO.length)]}\n🔢 Número: *${delDia(s + 'n', 99) + 1}*\n\n_Solo para divertirse._`);
        }
        case 'recordar': return recordar(ctx);
        case 'memoria': return memoria(ctx);
        case 'olvidame': return olvidame(ctx);
        case 'nota': case 'notas': return nota(ctx);
        case 'guardaraudio': case 'audios': case 'borraraudio': return audios(ctx);
        case 'reportar': return reportar(ctx);
        case 'sub': return sub(ctx);
        case 'probar': {
            return ctx.responder(`🌹 *Asuna Nexus*\n\n👤 ${ctx.nombre || 'Sin nombre'}\n📱 ${ctx.esGrupo ? "••" + ctx.numero.slice(-4) : "+" + ctx.numero}\n💬 ${ctx.esGrupo ? 'Grupo' : 'Privado'}${ctx.esOwner ? '\n👑 Owner' : ''}\n\n▶️ Toca o escribe *${P(ctx)}menu* para abrir el menú.`);
        }
        case 'picoyplaca': case 'captura': case 'nav':
            return ctx.responder(c === 'picoyplaca'
                ? '🚗 *Pico y placa* todavía no está disponible: las reglas cambian seguido y no quiero darte un dato viejo. Consulta la alcaldía de tu ciudad.'
                : '🖥️ Este comando necesita un navegador en el servidor y todavía no está instalado. Prueba *' + P(ctx) + 'web*.');
    }
}
