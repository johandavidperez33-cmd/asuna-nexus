// Juegos de grupo. Las respuestas sin # (trivia, ahorcado, mates…) llegan por ctx.escuchar.
// Todo en memoria con vencimiento; solo el dinero y las estadísticas se guardan.

import type { Contexto, Respuesta } from '../runtime.ts';
import { dinero, azar, elegir, arroba, tiempo, MIN, DIA, HORA, leerU, cambiarU, cobrar, pagar, objetivo, cantidad, anotar, Partidas, barajar, traer, verSaldo, responderConGif, conAnimaciones } from '../lib/comun.ts';
import { PREGUNTAS } from '../lib/preguntas.ts';
import { NOMBRES, imagen } from '../lib/pokedex.ts';

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Premio al que gana un juego de grupo (dinero + misión "juego"). */
function premiar(ctx: Contexto, jid: string, n: number): void {
    ctx.db.tocarUsuario(jid, '');
    ctx.db.sumarMonedas(jid, n);
    cambiarU(ctx.db, jid, (u) => {
        u.stats.juego = (u.stats.juego ?? 0) + 1;
        const hoy = Math.floor((Date.now() - 5 * HORA) / DIA);
        if (u.misiones.dia !== hoy) u.misiones = { dia: hoy, hechas: {}, cobradas: [] };
        u.misiones.hechas.juego = (u.misiones.hechas.juego ?? 0) + 1;
    });
}

const enCurso = new Partidas<string>(5_000); // chat → nombre del juego de preguntas activo

export async function ejecutar(original: Contexto): Promise<void> {
    const ctx = conAnimaciones(original);
    const fn = ({
        trivia: trivia, adivina: adivina, ahorcado: ahorcado, mates: mates, mix: mix, wordle: wordle,
        encuesta: encuesta, votar: votar, verdad: verdadReto, reto: verdadReto, vr: verdadReto,
        verdad18: verdadReto, reto18: verdadReto, yonunca18: verdadReto,
        carrera: carrera, bingo: bingo, unirme: unirme, iniciar: iniciar, bomba: bomba, pasar: pasar,
        secuestrar: secuestrar, rescatar: rescatar, protegerme: protegerme, tresenraya: tresenraya, triqui: tresenraya,
    } as Record<string, (c: Contexto) => Promise<void>>)[ctx.comando];
    if (fn) await fn(ctx);
}

/** Un juego de "el primero que responda bien gana". */
function primeroQueAcierte(ctx: Contexto, nombre: string, ms: number, correcta: (t: string) => boolean, premio: number, alGanar: (r: Respuesta) => string, alVencer: string): void {
    const clave = 'q:' + nombre;
    enCurso.set(ctx.chat, nombre, ms);
    ctx.escuchar(clave, ms, async (r) => {
        if (!correcta(sinTildes(r.texto))) return false;
        ctx.dejarDeEscuchar(clave);
        enCurso.delete(ctx.chat);
        premiar(ctx, r.remitente, premio);
        await r.responder(alGanar(r) + `\n💰 +${dinero(premio)}`, [r.remitente]);
        return true;
    });
    const t = setTimeout(() => {
        if (enCurso.get(ctx.chat) === nombre) { enCurso.delete(ctx.chat); ctx.dejarDeEscuchar(clave); void ctx.enviarA(ctx.chat, { text: alVencer }).catch(() => {}); }
    }, ms);
    t.unref();
}

async function ocupado(ctx: Contexto): Promise<boolean> {
    const j = enCurso.get(ctx.chat);
    if (j) await ctx.responder(`⏳ Ya hay un juego de *${j}* en curso. ¡Respóndanlo primero!`);
    return !!j;
}

// ── Preguntas ─────────────────────────────────────────────────
async function trivia(ctx: Contexto): Promise<void> {
    if (await ocupado(ctx)) return;
    const q = elegir(PREGUNTAS);
    const ops = barajar([...q.o]);
    const letra = 'abcd'[ops.indexOf(q.o[0])]!;
    primeroQueAcierte(ctx, 'trivia', 45_000, (t) => t === letra || t === sinTildes(q.o[0]), 3_000,
        (r) => `✅ ${arroba(r.remitente)} acertó: *${q.o[0]}*`, `⌛ Nadie acertó. Era *${letra}) ${q.o[0]}*.`);
    await ctx.responder(`🧠 *Trivia* (45 s)\n\n${q.p}\n\n${ops.map((o, i) => `${'abcd'[i]}) ${o}`).join('\n')}\n\n_Responde la letra (sin #). El primero gana._`);
}

const PELIS: [string, string][] = [
    ['🦁👑', 'el rey leon'], ['🧊⛵💔', 'titanic'], ['🕷️🧑', 'spiderman'], ['❄️👸⛄', 'frozen'], ['🦈🌊', 'tiburon'], ['👻🚫', 'cazafantasmas'],
    ['🧙‍♂️💍🌋', 'el señor de los anillos'], ['🦖🏝️', 'jurassic park'], ['🐠🔍', 'buscando a nemo'], ['🚗⚡', 'cars'], ['🏠🎈👴', 'up'],
    ['🤖🌱🌍', 'wall-e'], ['🐼🥋', 'kung fu panda'], ['🧸🤠🚀', 'toy story'], ['🦇🃏', 'batman'], ['⚡🧙‍♂️👓', 'harry potter'],
    ['👽📞🏠', 'et'], ['🐀👨‍🍳', 'ratatouille'], ['🌊👧🐷', 'moana'], ['💀🎸🌼', 'coco'],
];

async function adivina(ctx: Contexto): Promise<void> {
    if (await ocupado(ctx)) return;
    if ((ctx.args[0] ?? '').toLowerCase() === 'pokemon') {
        const id = azar(1, 151);
        const nombre = sinTildes(NOMBRES[id]!);
        primeroQueAcierte(ctx, 'adivina', 60_000, (t) => t === nombre, 3_000, (r) => `✅ ${arroba(r.remitente)} adivinó: ¡Es *${NOMBRES[id]}*!`, `⌛ Era *${NOMBRES[id]}*.`);
        try {
            const png = await traer(imagen(id), ctx.senal, 3 * 1024 * 1024);
            const sombra = await ctx.servicios.media.transformar('silueta', png, ['-i', 'pipe:0', '-vf', 'format=rgba,colorchannelmixer=rr=0:gg=0:bb=0', '-f', 'image2', '-vcodec', 'png', 'pipe:1']);
            return ctx.enviar({ image: sombra, caption: '❓ *¿Quién es ese Pokémon?* (60 s, responde sin #)' });
        } catch {
            return ctx.responder(`❓ *¿Quién es ese Pokémon?* Empieza por *${NOMBRES[id]![0]}* y tiene ${NOMBRES[id]!.length} letras. (sin #)`);
        }
    }
    const [emojis, peli] = elegir(PELIS);
    primeroQueAcierte(ctx, 'adivina', 60_000, (t) => t.replace(/^(el|la|los) /, '') === peli.replace(/^(el|la|los) /, ''), 2_500,
        (r) => `✅ ${arroba(r.remitente)} adivinó: *${peli}*`, `⌛ Era *${peli}*.`);
    await ctx.responder(`🎬 *Adivina la película*\n\n${emojis}\n\n_60 s, responde sin #_\n_También: #adivina pokemon_`);
}

const PALABRAS = ['aincrad', 'espada', 'dragon', 'pikachu', 'kamehameha', 'castillo', 'guerrero', 'mazmorra', 'sakura', 'tesoro', 'princesa', 'murcielago', 'computador', 'chocolate', 'guitarra', 'elefante', 'mariposa', 'bicicleta', 'telefono', 'universo', 'aventura', 'esmeralda', 'tormenta', 'volcan', 'pirata'];

async function ahorcado(ctx: Contexto): Promise<void> {
    if (await ocupado(ctx)) return;
    const palabra = elegir(PALABRAS);
    const vistas = new Set<string>(), malas: string[] = [];
    const dibujo = () => palabra.split('').map((l) => (vistas.has(l) ? l.toUpperCase() : '_')).join(' ');
    const clave = 'q:ahorcado';
    enCurso.set(ctx.chat, 'ahorcado', 5 * MIN);
    ctx.escuchar(clave, 5 * MIN, async (r) => {
        const t = sinTildes(r.texto);
        if (t === palabra) { ctx.dejarDeEscuchar(clave); enCurso.delete(ctx.chat); premiar(ctx, r.remitente, 4_000); await r.responder(`🎉 ${arroba(r.remitente)} adivinó *${palabra.toUpperCase()}* · +${dinero(4_000)}`, [r.remitente]); return true; }
        if (!/^[a-zñ]$/.test(t)) return false;
        if (vistas.has(t) || malas.includes(t)) { await r.responder(`🔁 La *${t}* ya salió.`); return true; }
        if (palabra.includes(t)) vistas.add(t); else malas.push(t);
        if (palabra.split('').every((l) => vistas.has(l))) { ctx.dejarDeEscuchar(clave); enCurso.delete(ctx.chat); premiar(ctx, r.remitente, 4_000); await r.responder(`🎉 ¡Completaron *${palabra.toUpperCase()}*! ${arroba(r.remitente)} puso la última letra · +${dinero(4_000)}`, [r.remitente]); return true; }
        if (malas.length >= 6) { ctx.dejarDeEscuchar(clave); enCurso.delete(ctx.chat); await r.responder(`💀 ¡Ahorcado! Era *${palabra.toUpperCase()}*.`); return true; }
        await r.responder(`🎯 ${dibujo()}\n❌ ${malas.join(' ') || '-'} (${6 - malas.length} vidas)`);
        return true;
    });
    await ctx.responder(`🪢 *Ahorcado* (5 min)\n\n${dibujo()}\n\n_Escriban una letra o la palabra (sin #)._`);
}

async function mates(ctx: Contexto): Promise<void> {
    if (await ocupado(ctx)) return;
    const op = elegir(['+', '-', '×']);
    const a = azar(5, op === '×' ? 15 : 99), b = azar(2, op === '×' ? 12 : 99);
    const res = op === '+' ? a + b : op === '-' ? a - b : a * b;
    primeroQueAcierte(ctx, 'mates', 30_000, (t) => t === String(res), 1_500, (r) => `✅ ${arroba(r.remitente)} respondió *${res}*`, `⌛ Era *${res}*.`);
    await ctx.responder(`🧮 *Reto de cuentas* (30 s)\n\n*${a} ${op} ${b} = ?*\n\n_Responde sin #_`);
}

async function mix(ctx: Contexto): Promise<void> {
    if (await ocupado(ctx)) return;
    const p = elegir(PALABRAS);
    let rev = p;
    while (rev === p) rev = barajar(p.split('')).join('');
    primeroQueAcierte(ctx, 'mix', 45_000, (t) => t === p, 2_000, (r) => `✅ ${arroba(r.remitente)} la ordenó: *${p}*`, `⌛ Era *${p}*.`);
    await ctx.responder(`🔀 *Ordena la palabra* (45 s)\n\n*${rev.toUpperCase()}*\n\n_Responde sin #_`);
}

// ── Wordle del día ────────────────────────────────────────────
const WORDLE = ['gatos', 'perro', 'arbol', 'casas', 'mundo', 'fuego', 'tigre', 'lunas', 'nubes', 'playa', 'rosas', 'queso', 'libro', 'campo', 'verde', 'negro', 'dulce', 'barco', 'joven', 'carta', 'magia', 'reina', 'poder', 'cielo', 'tarde', 'noche', 'canto', 'hielo', 'piano', 'llave'];

async function wordle(ctx: Contexto): Promise<void> {
    const dia = Math.floor((Date.now() - 5 * HORA) / DIA);
    const secreta = WORDLE[dia % WORDLE.length]!;
    const ambito = ctx.esGrupo ? ctx.chat : 'privado';
    const estado = ctx.db.dato<{ dia: number; ganador: string; intentos: Record<string, number> }>('wordle', ambito, { dia: 0, ganador: '', intentos: {} });
    if (estado.dia !== dia) { estado.dia = dia; estado.ganador = ''; estado.intentos = {}; }
    const p = sinTildes(ctx.args[0] ?? '');
    if (!p) return ctx.responder(`🟩 *Wordle del día*: adivina la palabra de 5 letras. *#wordle [palabra]* (6 intentos por persona).${estado.ganador ? `\n🏆 Hoy ya ganó ${arroba(estado.ganador)}.` : ''}`, estado.ganador ? [estado.ganador] : []);
    if (estado.ganador) return ctx.responder(`🏆 Hoy ya ganó ${arroba(estado.ganador)}. Vuelve mañana.`, [estado.ganador]);
    if (!/^[a-zñ]{5}$/.test(p)) return ctx.responder('🟩 La palabra debe tener 5 letras.');
    const n = (estado.intentos[ctx.remitente] ?? 0) + 1;
    if (n > 6) return ctx.responder('🟥 Ya usaste tus 6 intentos de hoy.');
    estado.intentos[ctx.remitente] = n;
    const fichas = p.split('').map((l, i) => (secreta[i] === l ? '🟩' : secreta.includes(l) ? '🟨' : '⬛')).join('');
    let extra = '';
    if (p === secreta) { estado.ganador = ctx.remitente; premiar(ctx, ctx.remitente, 20_000); extra = `\n🎉 ¡Ganaste *${dinero(20_000)}*!`; }
    ctx.db.guardarDato('wordle', ambito, estado);
    await ctx.responder(`${fichas}  ${p.toUpperCase()} (${n}/6)${extra}`);
}

// ── Encuesta (votos por comando) ──────────────────────────────
const encuestas = new Partidas<{ p: string; ops: string[]; votos: Map<string, number> }>(1_000);

async function encuesta(ctx: Contexto): Promise<void> {
    const partes = ctx.args.join(' ').split('|').map((s) => s.trim()).filter(Boolean);
    if (partes.length < 3 || partes.length > 11) return ctx.responder('📊 Uso: *#encuesta ¿Pregunta? | opción 1 | opción 2* (hasta 10 opciones)');
    const [p, ...ops] = partes;
    encuestas.set(ctx.chat, { p: p!, ops, votos: new Map() }, DIA);
    await ctx.responder(`📊 *${p}*\n\n${ops.map((o, i) => `${i + 1}. ${o}`).join('\n')}\n\nVota con *#votar [nº]* · resultados: *#votar*`);
}

async function votar(ctx: Contexto): Promise<void> {
    const e = encuestas.get(ctx.chat);
    if (!e) return ctx.responder('📊 No hay encuesta. Crea una con *#encuesta*.');
    const n = Number(ctx.args[0]);
    if (n >= 1 && n <= e.ops.length) e.votos.set(ctx.remitente, n - 1);
    const conteo = e.ops.map((_, i) => [...e.votos.values()].filter((v) => v === i).length);
    const total = e.votos.size || 1;
    await ctx.responder(`📊 *${e.p}*\n\n${e.ops.map((o, i) => `${i + 1}. ${o} — ${conteo[i]} (${Math.round(conteo[i]! * 100 / total)} %)`).join('\n')}\n\n${e.votos.size} votos`);
}

// ── Verdad o reto ─────────────────────────────────────────────
const VERDADES = ['¿Cuál es tu mayor miedo?', '¿A quién del grupo le tienes más confianza?', '¿Qué es lo más vergonzoso que te ha pasado?', '¿Cuál fue tu último crush?', '¿Qué mentira dijiste hace poco?', '¿Cuál es tu anime favorito y por qué?', '¿Qué harías con un millón de dólares?', '¿Cuál es tu peor hábito?', '¿Has stalkeado a alguien del grupo?', '¿Qué canción cantas a escondidas?'];
const RETOS = ['Manda un audio cantando 10 segundos 🎤', 'Cambia tu foto de perfil por una de un Pokémon por 1 hora', 'Escribe un piropo al de arriba', 'Manda el último sticker que guardaste', 'Imita a alguien del grupo en un audio', 'Escribe tu nombre con el codo', 'Cuenta un chiste malo', 'Manda una foto de lo que tengas a la izquierda', 'Habla como robot en tus próximos 3 mensajes', 'Declárale tu amor a un Pokémon'];
const VERDADES18 = ['¿Cuál es tu fantasía más loca?', '¿Dónde es el lugar más raro donde lo has hecho?', '¿Qué es lo primero que te fijas en alguien?', '¿Has enviado fotos atrevidas?', '¿Con quién del grupo tendrías una cita?'];
const RETOS18 = ['Describe tu beso perfecto', 'Manda un audio diciendo algo sexy', 'Di tu tipo ideal con detalles', 'Elige a alguien del grupo para una cita imaginaria', 'Escribe un mensaje coqueto al de abajo'];
const YONUNCA = ['Yo nunca he besado a alguien en la primera cita', 'Yo nunca he mandado un mensaje a la persona equivocada', 'Yo nunca me he enamorado de un personaje de anime', 'Yo nunca he hecho algo atrevido en público', 'Yo nunca he tenido un sueño subido de tono con alguien conocido'];

async function verdadReto(ctx: Contexto): Promise<void> {
    const c = ctx.comando;
    if (c.endsWith('18')) {
        if (!ctx.esGrupo || !ctx.db.grupo(ctx.chat)?.ajustes['18']) return ctx.responder('🔞 Solo con *#18on* activo en el grupo.');
    }
    const quien = objetivo(ctx) ?? ctx.remitente;
    const tipo = c === 'vr' ? elegir(['verdad', 'reto']) : c;
    const lista = ({ verdad: VERDADES, reto: RETOS, verdad18: VERDADES18, reto18: RETOS18, yonunca18: YONUNCA } as Record<string, string[]>)[tipo]!;
    const titulo = tipo.startsWith('verdad') ? '🤔 VERDAD' : tipo.startsWith('reto') ? '🔥 RETO' : '🍹 YO NUNCA';
    await ctx.responder(`${titulo} para ${arroba(quien)}\n\n${elegir(lista)}`, [quien]);
}

// ── Carrera y bingo (con inscripción) ─────────────────────────
interface Sala { tipo: 'carrera' | 'bingo'; apuesta: number; jugadores: string[]; creador: string }
const salas = new Partidas<Sala>(1_000);

async function abrirSala(ctx: Contexto, tipo: Sala['tipo']): Promise<void> {
    const sub = (ctx.args[0] ?? '').toLowerCase();
    if (sub === 'unirme') return unirme(ctx);
    if (sub === 'iniciar') return iniciar(ctx);
    if (salas.get(ctx.chat)) return ctx.responder('🎮 Ya hay una sala abierta. *#unirme* o *#iniciar*.');
    const apuesta = cantidad(ctx.args[0]) ?? 0;
    if (apuesta && !cobrar(ctx, apuesta)) return ctx.responder('💸 No tienes para esa apuesta.');
    salas.set(ctx.chat, { tipo, apuesta, jugadores: [ctx.remitente], creador: ctx.remitente }, 5 * MIN);
    await ctx.responder(`${tipo === 'carrera' ? '🏇 *Carrera de caballos*' : '🎱 *Bingo*'}${apuesta ? ` · entrada *${dinero(apuesta)}*` : ''}\nÚnanse con *#unirme* · empieza con *#iniciar* (mín. 2).`);
}

async function carrera(ctx: Contexto): Promise<void> { return abrirSala(ctx, 'carrera'); }
async function bingo(ctx: Contexto): Promise<void> { return abrirSala(ctx, 'bingo'); }

async function unirme(ctx: Contexto): Promise<void> {
    const s = salas.get(ctx.chat);
    if (!s) { const m = mafiaAbierta(ctx.chat); if (m) return m(ctx); return ctx.responder('🎮 No hay sala abierta. Crea una con *#carrera*, *#bingo* o *#mafia crear*.'); }
    if (s.jugadores.includes(ctx.remitente)) return ctx.responder('✅ Ya estás dentro.');
    if (s.jugadores.length >= 12) return ctx.responder('🚪 La sala está llena (12).');
    if (s.apuesta && !cobrar(ctx, s.apuesta)) return ctx.responder(`💸 La entrada cuesta *${dinero(s.apuesta)}*.`);
    s.jugadores.push(ctx.remitente);
    await ctx.responder(`✅ ${arroba(ctx.remitente)} se unió (${s.jugadores.length}).`, [ctx.remitente]);
}

async function iniciar(ctx: Contexto): Promise<void> {
    const s = salas.get(ctx.chat);
    if (!s) { const m = mafiaIniciar(ctx.chat); if (m) return m(ctx); return ctx.responder('🎮 No hay sala abierta.'); }
    if (s.jugadores.length < 2) return ctx.responder('👥 Se necesitan al menos 2 jugadores.');
    salas.delete(ctx.chat);
    const pozo = s.apuesta * s.jugadores.length || 5_000;
    let ganador: string, relato: string;
    if (s.tipo === 'carrera') {
        const caballos = ['🐎', '🦄', '🐴', '🏇', '🐆', '🐕', '🐢', '🐇', '🦓', '🐪', '🦌', '🐖'];
        const pos = s.jugadores.map(() => 0);
        while (Math.max(...pos) < 20) pos.forEach((_, i) => (pos[i]! += azar(0, 4)));
        const max = Math.max(...pos);
        const gi = barajar(pos.map((p, i) => [p, i] as const).filter(([p]) => p === max))[0]![1];
        ganador = s.jugadores[gi]!;
        relato = s.jugadores.map((j, i) => `${'·'.repeat(Math.min(20, pos[i]!))}${caballos[i]} ${arroba(j)}`).join('\n');
    } else {
        const cartones = new Map(s.jugadores.map((j) => [j, new Set(barajar(Array.from({ length: 50 }, (_, i) => i + 1)).slice(0, 5))]));
        const bolas = barajar(Array.from({ length: 50 }, (_, i) => i + 1));
        const salidas: number[] = [];
        let g: string | undefined;
        for (const b of bolas) { salidas.push(b); for (const [j, c] of cartones) { c.delete(b); if (!c.size) { g = j; break; } } if (g) break; }
        ganador = g!;
        relato = `Bolas: ${salidas.join(', ')}`;
    }
    premiar(ctx, ganador, pozo);
    await ctx.responder(`${s.tipo === 'carrera' ? '🏁' : '🎱'} *¡Resultado!*\n\n${relato}\n\n🏆 Gana ${arroba(ganador)} y se lleva *${dinero(pozo)}*`, s.jugadores);
}

// La mafia vive en otro archivo; estos ganchos permiten que #unirme / #iniciar sirvan para las tres salas.
let mafiaAbierta: (chat: string) => ((c: Contexto) => Promise<void>) | null = () => null;
let mafiaIniciar: (chat: string) => ((c: Contexto) => Promise<void>) | null = () => null;
export function conectarMafia(a: typeof mafiaAbierta, b: typeof mafiaIniciar): void { mafiaAbierta = a; mafiaIniciar = b; }

// ── Bomba (papa caliente) ─────────────────────────────────────
const bombas = new Partidas<{ quien: string; jugadores: Set<string> }>(1_000);

async function bomba(ctx: Contexto): Promise<void> {
    if (bombas.get(ctx.chat)) return ctx.responder('💣 ¡Ya hay una bomba! Pásala con *#pasar @alguien*.');
    const b = { quien: ctx.remitente, jugadores: new Set([ctx.remitente]) };
    const ms = azar(20, 60) * 1000;
    bombas.set(ctx.chat, b, ms + 5_000);
    setTimeout(() => {
        if (bombas.get(ctx.chat) !== b) return;
        bombas.delete(ctx.chat);
        const perdida = Math.min(5_000, ctx.db.usuario(b.quien)?.monedas ?? 0);
        if (perdida) ctx.db.sumarMonedas(b.quien, -perdida);
        void ctx.enviarA(ctx.chat, { text: `💥 *¡BOOM!* La bomba explotó en manos de ${arroba(b.quien)}${perdida ? ` (−${dinero(perdida)})` : ''}.`, mentions: [b.quien] }).catch(() => {});
    }, ms).unref();
    await ctx.responder(`💣 ${arroba(ctx.remitente)} encendió una bomba. ¡Pásala rápido con *#pasar @alguien*! (explota entre 20 y 60 s)`, [ctx.remitente]);
}

async function pasar(ctx: Contexto): Promise<void> {
    const b = bombas.get(ctx.chat);
    if (!b) return ctx.responder('💣 No hay bomba.');
    if (b.quien !== ctx.remitente) return ctx.responder('💣 La bomba no la tienes tú.');
    const v = objetivo(ctx);
    if (!v || v === ctx.remitente) return ctx.responder('💣 Uso: *#pasar @alguien*');
    b.quien = v; b.jugadores.add(v);
    await ctx.responder(`💣 ${arroba(ctx.remitente)} le pasó la bomba a ${arroba(v)}. ¡Corre!`, [ctx.remitente, v]);
}

// ── Secuestro ─────────────────────────────────────────────────
const secuestros = new Partidas<{ captor: string; rescate: number }>(2_000);

async function secuestrar(ctx: Contexto): Promise<void> {
    const v = objetivo(ctx);
    if (!v || v === ctx.remitente) return ctx.responder('🦹 Uso: *#secuestrar @usuario [rescate]*');
    const k = ctx.chat + '|' + v;
    if (secuestros.get(k)) return ctx.responder('🦹 Ya está secuestrado/a.');
    const dv = leerU(ctx.db, v);
    if (dv.protegidoHasta > Date.now()) return ctx.responder(`🛡️ ${arroba(v)} está protegido/a.`, [v]);
    if (!cobrar(ctx, 3_000)) return ctx.responder('💸 Secuestrar cuesta *¥3.000* (la camioneta no es gratis).');
    const rescate = Math.min(100_000, cantidad(ctx.args.find((a) => /^\d/.test(a))) ?? 5_000);
    const ms = 10 * MIN;
    secuestros.set(k, { captor: ctx.remitente, rescate }, ms);
    ctx.silenciar(v, ms);
    await responderConGif(ctx, 'carry', `🦹 ${arroba(ctx.remitente)} secuestró a ${arroba(v)} por 10 min. Sus mensajes se borran 🤐\nAlguien puede pagar *${dinero(rescate)}* con *#rescatar @${v.split('@')[0]}*. _(El bot debe ser admin para borrar.)_`, [ctx.remitente, v]);
}

async function rescatar(ctx: Contexto): Promise<void> {
    const v = objetivo(ctx);
    const s = v ? secuestros.get(ctx.chat + '|' + v) : undefined;
    if (!v || !s) return ctx.responder('🚓 Uso: *#rescatar @secuestrado*');
    if (!cobrar(ctx, s.rescate)) return ctx.responder(`💸 El rescate es *${dinero(s.rescate)}*.`);
    secuestros.delete(ctx.chat + '|' + v);
    ctx.silenciar(v, 0);
    pagar(ctx, s.rescate, s.captor);
    await responderConGif(ctx, 'hug', `🚓 ${arroba(ctx.remitente)} pagó *${dinero(s.rescate)}* y liberó a ${arroba(v)}.`, [ctx.remitente, v, s.captor]);
}

async function protegerme(ctx: Contexto): Promise<void> {
    if (!cobrar(ctx, 2_000)) return ctx.responder('💸 El escudo cuesta *¥2.000*.');
    const hasta = cambiarU(ctx.db, ctx.remitente, (u) => (u.protegidoHasta = Math.max(Date.now(), u.protegidoHasta) + 10 * MIN));
    await ctx.responder(`🛡️ Protegido/a por *${tiempo(hasta - Date.now())}*. Saldo: ${verSaldo(ctx)}`);
}

// ── Tres en raya ──────────────────────────────────────────────
interface Triqui { t: string[]; x: string; o: string; turno: 'X' | 'O'; apuesta: number }
const triquis = new Partidas<Triqui>(1_000);
const LINEAS = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
function ganadorT(t: string[]): string | null {
    const l = LINEAS.find(([a, b, c]) => t[a!] !== ' ' && t[a!] === t[b!] && t[b!] === t[c!]);
    if (l) return t[l[0]!]!;
    return t.includes(' ') ? null : 'empate';
}
const verT = (t: string[]) => [0, 3, 6].map((i) => t.slice(i, i + 3).map((c, k) => (c === 'X' ? '❌' : c === 'O' ? '⭕' : ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'][i + k])).join('')).join('\n');

function jugadaBot(t: string[]): number {
    const libre = t.map((c, i) => (c === ' ' ? i : -1)).filter((i) => i >= 0);
    for (const s of ['O', 'X']) for (const i of libre) { const c = [...t]; c[i] = s; if (ganadorT(c) === s) return i; }
    if (t[4] === ' ') return 4;
    return elegir(libre);
}

async function tresenraya(ctx: Contexto): Promise<void> {
    if (triquis.get(ctx.chat)) return ctx.responder('⭕ Ya hay un triqui en curso. Jueguen con un número 1-9 (sin #).');
    const rival = objetivo(ctx);
    const apuesta = rival ? cantidad(ctx.args.find((a) => /^\d/.test(a))) ?? 0 : 0;
    if (apuesta && !cobrar(ctx, apuesta)) return ctx.responder('💸 No tienes para esa apuesta.');
    const j: Triqui = { t: Array(9).fill(' '), x: ctx.remitente, o: rival && rival !== ctx.remitente ? rival : 'bot', turno: 'X', apuesta };
    triquis.set(ctx.chat, j, 10 * MIN);
    let apuestaRival = j.o === 'bot' || !apuesta;
    const clave = 'triqui';
    ctx.escuchar(clave, 10 * MIN, async (r) => {
        const e = triquis.get(ctx.chat);
        if (!e) { ctx.dejarDeEscuchar(clave); return false; }
        const n = Number(r.texto.trim());
        if (!Number.isInteger(n) || n < 1 || n > 9) return false;
        const toca = e.turno === 'X' ? e.x : e.o;
        if (r.remitente !== toca) return false;
        if (!apuestaRival && r.remitente === e.o) {
            if ((ctx.db.usuario(e.o)?.monedas ?? 0) < e.apuesta) { triquis.delete(ctx.chat); ctx.dejarDeEscuchar(clave); ctx.db.sumarMonedas(e.x, e.apuesta); await r.responder('💸 No tienes para la apuesta. Triqui cancelado.'); return true; }
            ctx.db.sumarMonedas(e.o, -e.apuesta); apuestaRival = true;
        }
        if (e.t[n - 1] !== ' ') { await r.responder('🚫 Esa casilla está ocupada.'); return true; }
        e.t[n - 1] = e.turno;
        let g = ganadorT(e.t);
        if (!g && e.o === 'bot') { e.t[jugadaBot(e.t)] = 'O'; g = ganadorT(e.t); }
        else e.turno = e.turno === 'X' ? 'O' : 'X';
        if (!g) { await r.responder(`${verT(e.t)}\n\nTurno de ${e.o === 'bot' ? arroba(e.x) : arroba(e.turno === 'X' ? e.x : e.o)}`, [e.x, ...(e.o !== 'bot' ? [e.o] : [])]); return true; }
        triquis.delete(ctx.chat); ctx.dejarDeEscuchar(clave);
        const pozo = e.apuesta * 2;
        let fin = '🤝 ¡Empate!';
        if (g === 'empate') { if (e.apuesta) { ctx.db.sumarMonedas(e.x, e.apuesta); if (e.o !== 'bot') ctx.db.sumarMonedas(e.o, e.apuesta); } }
        else { const w = g === 'X' ? e.x : e.o; if (w === 'bot') fin = '🤖 ¡Gané yo!'; else { premiar(ctx, w, pozo || 1_000); fin = `🏆 Gana ${arroba(w)} (+${dinero(pozo || 1_000)})`; } }
        await r.responder(`${verT(e.t)}\n\n${fin}`, [e.x, ...(e.o !== 'bot' ? [e.o] : [])]);
        return true;
    });
    await ctx.responder(`⭕ *Tres en raya*: ${arroba(j.x)} (❌) vs ${j.o === 'bot' ? '🤖 Asuna' : arroba(j.o)} (⭕)${apuesta ? ` por ${dinero(apuesta)} c/u` : ''}\n\n${verT(j.t)}\n\nEscribe el número de la casilla (sin #).`, [j.x, ...(j.o !== 'bot' ? [j.o] : [])]);
}

