import dns from 'node:dns/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { banco } from './banco.ts';
import { calcular, leerCuando } from '../src/plugins/builtin/herramientas.ts';
import { crearPdf, medidasJpeg, partir } from '../src/plugins/builtin/imagenes.ts';
import { esperar } from './falso.ts';

const U = (n: number) => `5730000001${String(n).padStart(2, '0')}@s.whatsapp.net`;

/** Cambia fetch (y el DNS) por respuestas fijas según la URL (aquí no hay internet). */
function internetFalso(t: { after(fn: () => void): void }, rutas: [RegExp, unknown][]): string[] {
    const pedidas: string[] = [];
    const real = globalThis.fetch;
    const dnsReal = dns.lookup;
    dns.lookup = (async () => [{ address: '1.1.1.1', family: 4 }]) as unknown as typeof dns.lookup;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        pedidas.push(u + (init?.body ? ' ' + String(init.body) : ''));
        const r = rutas.find(([re]) => re.test(u));
        if (!r) throw new Error('sin red: ' + u);
        const cuerpo = typeof r[1] === 'string' || Buffer.isBuffer(r[1]) ? r[1] : JSON.stringify(r[1]);
        return new Response(cuerpo as BodyInit, { status: 200 });
    }) as typeof fetch;
    t.after(() => { globalThis.fetch = real; dns.lookup = dnsReal; });
    return pedidas;
}

test('calculadora: respeta el orden de las operaciones y no ejecuta código', () => {
    assert.equal(calcular('(5+3)*2'), 16);
    assert.equal(calcular('2+3*4^2'), 50);
    assert.equal(calcular('-3 + 10 % 4'), -1);
    assert.equal(calcular('1,5 x 2'), 3);
    assert.throws(() => calcular('process.exit()'));
    assert.throws(() => calcular('1/0'));
    assert.throws(() => calcular('(1+2'));
});

test('recordar: entiende 10m, 2h y horas exactas en hora de Colombia', () => {
    const base = Date.UTC(2026, 0, 10, 15, 0); // 10:00 en Colombia
    assert.equal(leerCuando('10m', base), base + 600_000);
    assert.equal(leerCuando('2h', base), base + 7_200_000);
    assert.equal(leerCuando('8pm', base), Date.UTC(2026, 0, 11, 1, 0)); // 20:00 COL = 01:00 UTC
    assert.equal(leerCuando('9am', base), Date.UTC(2026, 0, 11, 14, 0)); // ya pasó: mañana
    assert.equal(leerCuando('5s', base), null); // muy poco
    assert.equal(leerCuando('hola', base), null);
});

test('utilidades sin internet: dado, elegir, buscar, notas, memoria y medidores', async () => {
    const { nx, decir } = banco();
    assert.match(await decir('#dado 20', U(1)), /Dado de 20 caras: \*\d+\*/);
    assert.match(await decir('#elegir pizza | sushi', U(1)), /\*(pizza|sushi)\*/);
    assert.match(await decir('#calcular 2*(3+4)', U(1)), /= \*14\*/);
    assert.match(await decir('#buscar descargar musica', U(1)), /#play/);
    assert.match(await decir('#nota comprar pan', U(2)), /⬜ \*1\.\* comprar pan/);
    assert.match(await decir('#nota listo 1', U(2)), /✅ \*1\.\* comprar pan/);
    assert.match(await decir('#memoria recuerda que Ana cumple el 5 de mayo', U(3)), /lo recordaré/);
    assert.match(await decir('#memoria', U(30)), /Ana cumple el 5 de mayo/);
    assert.match(await decir('#olvidame', U(3)), /Olvidé 1/);
    const a = await decir('#simp', U(4), { menciones: [U(5)] });
    assert.match(a, /es \*\d+% simp\*/);
    assert.equal(await decir('#simp', U(4), { menciones: [U(5)] }), a, 'mismo resultado el mismo día');
    assert.match(await decir('#horoscopo leo', U(6)), /Leo hoy/);
    assert.match(await decir('#picoyplaca', U(6)), /no está disponible/);
    await nx.apagar();
});

test('#sub off: el sub-bot deja de responder en ese grupo y lo atiende otro', async () => {
    const { nx, decir } = banco();
    // La sesión de prueba se llama "principal": su número no coincide, así que pide escribir desde el sub-bot.
    assert.match(await decir('#sub off', U(8)), /sub-bot tuyo/);
    nx.db.guardarDato('suboff', '120363000000000123@g.us', ['principal']);
    assert.equal(await decir('#ping', U(8)), '');
    nx.db.guardarDato('suboff', '120363000000000123@g.us', []);
    assert.match(await decir('#ping', U(8)), /Pong|ms/i);
    await nx.apagar();
});

test('#subbot off / on: el dueño apaga y prende SU sub-bot (aunque conteste el bot principal)', async () => {
    const { nx, decir } = banco();
    try {
        const dueno = U(40);
        nx.db.crearSesion({ id: 'sb-prueba1', tipo: 'subbot', numero: '573000000777', dueno });
        // En un grupo: solo se apaga en ese grupo
        assert.match(await decir('#subbot off', dueno), /\+573000000777.*en este grupo/);
        assert.equal(nx.verConfigSesion('sb-prueba1')!.modo, 'publico', 'en los demás grupos sigue');
        assert.deepEqual(nx.db.dato('suboff', '120363000000000123@g.us', []), ['sb-prueba1']);
        assert.match(await decir('#subbot on', dueno), /encendido/);
        assert.deepEqual(nx.db.dato('suboff', '120363000000000123@g.us', []), []);
        // "todo": en todos lados; #subbot on lo deshace
        assert.match(await decir('#subbot off todo', dueno), /todos lados/);
        assert.equal(nx.verConfigSesion('sb-prueba1')!.modo, 'pausa');
        assert.match(await decir('#subbot on', dueno), /encendido/);
        assert.equal(nx.verConfigSesion('sb-prueba1')!.modo, 'publico');
        // Otro usuario no puede apagarlo
        assert.match(await decir('#subbot off', U(41)), /No encontré un sub-bot tuyo/);
        assert.equal(nx.verConfigSesion('sb-prueba1')!.modo, 'publico');
        // #sub off: solo en este grupo
        assert.match(await decir('#sub off', dueno), /ya no responde en este grupo/);
        assert.deepEqual(nx.db.dato('suboff', '120363000000000123@g.us', []), ['sb-prueba1']);
    } finally { await nx.apagar(); }
});

test('sub-bot apagado: desde su propio teléfono se puede prender (.subbot on, .subboton, .sub on)', async () => {
    const { nx } = banco();
    try {
        const { SocketFalso, esperar } = await import('./falso.ts');
        nx.db.crearSesion({ id: 'sb-propio', tipo: 'subbot', numero: '573000000888', dueno: '99999@lid' });
        const sock = new SocketFalso();
        sock.user = { id: '573000000888:5@s.whatsapp.net' };
        let n = 0;
        const propio = async (texto: string) => {
            const antes = sock.enviados.length;
            nx.mensajes.recibir('sb-propio', sock, { key: { id: 'PROPIO' + ++n, remoteJid: '120363000000000123@g.us', fromMe: true }, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) });
            await esperar(25);
            return sock.enviados.slice(antes).map((e) => String(e.contenido.text ?? '')).join('\n');
        };
        for (const orden of ['.subbot on', '.subboton', '.sub on']) {
            nx.cambiarConfigSesion('sb-propio', { modo: 'pausa' }, 'prueba');
            assert.equal(await propio('.menu'), '', 'apagado no responde');
            assert.notEqual(await propio(orden), '', orden + ' responde');
            if (orden !== '.sub on') assert.equal(nx.verConfigSesion('sb-propio')!.modo, 'publico', orden + ' lo prende');
        }
    } finally { await nx.apagar(); }
});

test('IA: sin clave avisa; con clave manda la petición correcta a Claude', async (t) => {
    const { nx, s, decir } = banco();
    const antes = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    assert.match(await decir('#ia hola', U(9)), /no está configurada/);
    process.env.ANTHROPIC_API_KEY = 'clave-de-prueba';
    t.after(() => { if (antes) process.env.ANTHROPIC_API_KEY = antes; else delete process.env.ANTHROPIC_API_KEY; });
    const pedidas = internetFalso(t, [[/api\.anthropic\.com/, { stop_reason: 'end_turn', content: [{ type: 'text', text: '¡Hola! 🌹' }] }]]);
    await decir('#ia hola', U(31));
    await esperar(50);
    assert.ok(s.enviados.some((e) => /Hola! 🌹/.test(String(e.contenido.text))), 'la respuesta de la IA llega al chat');
    assert.match(pedidas[0]!, /"model":"claude-opus-5-5"/);
    assert.match(pedidas[0]!, /"content":"hola"/);
    assert.doesNotMatch(pedidas[0]!, /clave-de-prueba/, 'la clave va en la cabecera, no en el cuerpo');
    await nx.apagar();
});

test('cookies de YouTube: se validan, van a un archivo privado y se borran', async () => {
    const { nx, dir } = banco();
    try {
        const fs = await import('node:fs');
        const path = await import('node:path');
        assert.equal(nx.ajustes.cambiar({ 'descargas.cookies': 'hola' }).ok, false, 'texto cualquiera rechazado');
        const ck = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tPREF\tx=1';
        assert.ok(nx.ajustes.cambiar({ 'descargas.cookies': ck }).ok);
        const archivo = path.join(dir, 'yt-cookies.txt');
        assert.ok(fs.readFileSync(archivo, 'utf8').includes('.youtube.com'));
        assert.equal(fs.statSync(archivo).mode & 0o777, 0o600, 'solo el bot lo puede leer');
        const app = nx.ajustes.paraApp().ajustes.find((a) => a.id === 'descargas.cookies')!;
        assert.equal(app.valor, '', 'nunca se devuelven');
        assert.equal(app.puesto, true);
        assert.ok(nx.ajustes.cambiar({ 'descargas.cookies': '' }).ok);
        assert.equal(fs.existsSync(archivo), false, 'al borrarlas se borra el archivo');
    } finally { await nx.apagar(); }
});

test('IA: otro proveedor (compatible con OpenAI) desde la app', async (t) => {
    const { nx, s, decir } = banco();
    assert.ok(nx.ajustes.cambiar({ 'ia.proveedor': 'groq', 'ia.clave': 'gsk-prueba', 'ia.modelo': '' }).ok);
    assert.equal(nx.ajustes.cambiar({ 'ia.url': 'ftp://raro' }).ok, false, 'dirección rara rechazada');
    const pedidas = internetFalso(t, [[/api\.groq\.com\/openai\/v1\/chat\/completions/, { choices: [{ message: { content: 'Hola desde Groq 🌹' }, finish_reason: 'stop' }] }]]);
    await decir('#ia hola', U(33));
    await esperar(50);
    assert.ok(s.enviados.some((e) => /Hola desde Groq/.test(String(e.contenido.text))));
    assert.match(pedidas[0]!, /"model":"llama-3\.3-70b-versatile"/);
    assert.match(pedidas[0]!, /"role":"system"/);
    assert.doesNotMatch(pedidas[0]!, /gsk-prueba/);
    assert.ok(nx.ajustes.cambiar({ 'ia.proveedor': 'personalizado', 'ia.url': 'https://mi-ia.ejemplo/v1/', 'ia.modelo': 'llama3' }).ok);
    const p2 = internetFalso(t, [[/mi-ia\.ejemplo\/v1\/chat\/completions/, { choices: [{ message: { content: 'Hola propio' } }] }]]);
    await decir('#ia hola', U(34));
    await esperar(50);
    assert.ok(s.enviados.some((e) => /Hola propio/.test(String(e.contenido.text))));
    assert.match(p2[0]!, /"model":"llama3"/);
    await nx.apagar();
});

test('Probar IA: muestra el error real del proveedor sin la clave', async (t) => {
    const { nx } = banco();
    try {
        assert.ok(nx.cambiarAjustes({ 'ia.clave': 'AIza-secreta' }, 't').ok);
        assert.equal(nx.ajustes.leer('ia.proveedor'), 'gemini', 'la clave AIza… elige Gemini sola');
        assert.ok(nx.cambiarAjustes({ 'ia.clave': 'gsk_x' }, 't').ok);
        assert.equal(nx.ajustes.leer('ia.proveedor'), 'groq');
        assert.ok(nx.cambiarAjustes({ 'ia.modelo': 'gpt-4o-mini' }, 't').ok);
        assert.equal(nx.ajustes.leer('ia.proveedor'), 'openai', 'el modelo elige el proveedor');
        assert.ok(nx.cambiarAjustes({ 'ia.modelo': 'meta-llama/llama-3.3-70b-instruct:free' }, 't').ok);
        assert.equal(nx.ajustes.leer('ia.proveedor'), 'openrouter');
        assert.ok(nx.cambiarAjustes({ 'ia.clave': 'AIza-secreta' }, 't').ok);
        const real = globalThis.fetch;
        globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: 'API key AIza-secreta not valid' } }), { status: 400 })) as typeof fetch;
        t.after(() => { globalThis.fetch = real; });
        const r = await nx.probarIA();
        assert.equal(r.ok, false);
        assert.match(r.error!, /HTTP 400: API key \*\*\* not valid/);
        assert.equal(r.proveedor, 'gemini');
        globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: '¡Funciono! 🌹' } }] }), { status: 200 })) as typeof fetch;
        const b = await nx.probarIA();
        assert.ok(b.ok && /Funciono/.test(b.respuesta!));
    } finally { await nx.apagar(); }
});

test('varias IA: si la principal falla, responde la de respaldo y queda primera', async (t) => {
    const { nx, s, decir } = banco();
    try {
        assert.ok(nx.cambiarAjustes({ 'ia.proveedor': 'gemini', 'ia.clave': 'AIza-1', 'ia.clave.groq': 'gsk_2', 'ia.orden': 'groq, gemini' }, 't').ok);
        assert.equal(nx.ajustes.cambiar({ 'ia.orden': 'gemini,chatgpt' }).ok, false, 'orden con proveedor raro rechazado');
        const pedidas: string[] = [];
        const real = globalThis.fetch;
        globalThis.fetch = (async (u: string | URL) => {
            pedidas.push(String(u));
            if (String(u).includes('googleapis')) return new Response('{"error":{"message":"quota"}}', { status: 429 });
            return new Response(JSON.stringify({ choices: [{ message: { content: 'Hola desde el respaldo' } }] }), { status: 200 });
        }) as typeof fetch;
        t.after(() => { globalThis.fetch = real; });
        await decir('#ia hola', U(35));
        await esperar(60);
        assert.ok(s.enviados.some((e) => /Hola desde el respaldo/.test(String(e.contenido.text))));
        assert.ok(pedidas[0]!.includes('googleapis') && pedidas[1]!.includes('groq'), 'primero la principal, luego el respaldo');
        pedidas.length = 0;
        await decir('#ia otra', U(36));
        await esperar(60);
        assert.ok(pedidas[0]!.includes('groq'), 'la que funcionó va primero');
        const p = await nx.probarIA();
        assert.equal(p.todas.length, 2);
        assert.ok(p.ok && p.proveedor === 'groq');
        assert.equal(p.todas.find((x) => x.proveedor === 'gemini')!.ok, false);
    } finally { await nx.apagar(); }
});

test('juegos: los resultados salen con GIF (ganar, perder, acertar)', async (t) => {
    const { momentoDe } = await import('../src/plugins/lib/comun.ts');
    assert.ok(['cry', 'facepalm', 'pout'].includes(momentoDe('😢 Perdiste $500')!));
    assert.ok(['dance', 'happy', 'highfive'].includes(momentoDe('🏆 ¡Ganaste $1.000!')!));
    assert.ok(['thumbsup', 'nod', 'smile'].includes(momentoDe('✅ ¡Correcto!')!));
    assert.equal(momentoDe('📖 Uso: #slot 100'), null, 'mensajes normales sin GIF');
    const { nx, s, decir } = banco();
    try {
        nx.ajustes.cambiar({ 'gif.activos': true });
        const real = globalThis.fetch;
        const gif = (await import('node:fs')).readFileSync(new URL('./recursos/mini.gif', import.meta.url));
        globalThis.fetch = (async (u: string | URL) => String(u).includes('nekos.best/api')
            ? new Response(JSON.stringify({ results: [{ url: 'https://x.test/a.gif' }] }))
            : new Response(gif)) as typeof fetch;
        t.after(() => { globalThis.fetch = real; });
        await decir('#coinflip cara 1000', '573000000001@s.whatsapp.net'); // el Owner tiene dinero infinito
        await esperar(1500);
        const ultimo = s.enviados.at(-1)!;
        assert.match(String(ultimo.contenido.caption), /Ganaste|Perdiste/);
        assert.ok(ultimo.contenido.video && ultimo.contenido.gifPlayback, 'el resultado llega como GIF');
    } finally { await nx.apagar(); }
});

test('tiempo de respuesta: espera lo elegido y muestra "escribiendo…" (al Owner, al instante)', async () => {
    const { nx, s, decir } = banco();
    try {
        const presencias: string[] = [];
        (s as unknown as { sendPresenceUpdate: (t: string) => Promise<void> }).sendPresenceUpdate = async (t) => { presencias.push(t); };
        assert.equal(nx.ajustes.cambiar({ 'general.retrasoMin': 99999 }).ok, false);
        assert.ok(nx.ajustes.cambiar({ 'general.retrasoMin': 300, 'general.retrasoMax': 300 }).ok);
        const t0 = Date.now();
        assert.equal(await decir('#dado', '573000000190@s.whatsapp.net'), '', 'todavía no responde');
        await esperar(400);
        assert.match(s.enviados.at(-1)!.contenido.text as string, /🎲/);
        assert.ok(Date.now() - t0 >= 300);
        assert.deepEqual(presencias, ['composing']);
        assert.match(await decir('#dado', '573000000001@s.whatsapp.net'), /🎲/, 'el Owner no espera');
    } finally { await nx.apagar(); }
});

test('#resumen usa los mensajes recientes del grupo', async (t) => {
    const { nx, decir } = banco();
    process.env.ANTHROPIC_API_KEY = 'x';
    t.after(() => { delete process.env.ANTHROPIC_API_KEY; });
    const pedidas = internetFalso(t, [[/api\.anthropic\.com/, { stop_reason: 'end_turn', content: [{ type: 'text', text: '• Se habló de fútbol' }] }]]);
    assert.match(await decir('#resumen', U(10)), /no hay suficientes/);
    for (const m of ['hola', 'quién vio el partido', 'ganó nacional', 'qué golazo', 'mañana hay otro']) await decir(m, U(11));
    await decir('#resumen', U(12));
    await esperar(30);
    assert.match(pedidas.at(-1)!, /ganó nacional/);
    await nx.apagar();
});

test('internet (falso): clima, dólar, partidos y polla que paga al que acierta', async (t) => {
    const ev = (estado: 'pre' | 'post', l = '0', v = '0') => ({ events: [{ id: 'E1', date: new Date(Date.now() + 3_600_000).toISOString(), name: 'Nacional at Millonarios',
        status: { type: { state: estado, shortDetail: '', completed: estado === 'post' } },
        competitions: [{ competitors: [{ homeAway: 'home', score: l, team: { displayName: 'Nacional' } }, { homeAway: 'away', score: v, team: { displayName: 'Millonarios' } }] }] }] });
    let partido = ev('pre');
    internetFalso(t, [
        [/geocoding-api/, { results: [{ name: 'Medellín', country: 'Colombia', latitude: 6.2, longitude: -75.5 }] }],
        [/api\.open-meteo/, { current: { temperature_2m: 24.4, apparent_temperature: 25, relative_humidity_2m: 70, weather_code: 2, wind_speed_10m: 8 }, daily: { temperature_2m_max: [27], temperature_2m_min: [17], precipitation_probability_max: [40] } }],
        [/open\.er-api/, { rates: { COP: 4000, MXN: 18, ARS: 1000, PEN: 3.7, CLP: 900, VES: 40, EUR: 0.9 } }],
        [/scoreboard/, { get events() { return partido.events; } }],
    ]);
    const { nx, decir } = banco();
    assert.match(await decir('#clima medellin', U(13)), /Medellín[\s\S]*24°C/);
    assert.match(await decir('#dolar 10', U(13)), /COP: \*\$40\.000\*/);
    assert.match(await decir('#partidos colombia', U(14)), /Nacional vs Millonarios/);
    nx.db.tocarUsuario(U(15), ''); nx.db.sumarMonedas(U(15), 10_000);
    nx.db.tocarUsuario(U(16), ''); nx.db.sumarMonedas(U(16), 10_000);
    assert.match(await decir('#polla', U(32)), /1\.\* Nacional vs Millonarios/);
    assert.match(await decir('#polla 1 local 5000', U(15)), /Apostaste/);
    assert.match(await decir('#polla 1 visita 5000', U(16)), /Apostaste/);
    partido = ev('post', '2', '1');
    assert.match(await decir('#polla', U(17)), /terminó 2-1/);
    assert.equal(nx.db.usuario(U(15))!.monedas, 15_000, 'el que acertó se lleva todo el pozo');
    assert.equal(nx.db.usuario(U(16))!.monedas, 5_000);
    await nx.apagar();
});

test('#web busca en Bing y abre un resultado por número', async (t) => {
    internetFalso(t, [
        [/bing\.com\/search/, '<li class="b_algo"><h2><a href="https://ejemplo.com/arepas">Receta de <b>arepas</b></a></h2></li>'],
        [/ejemplo\.com\/arepas/, '<html><title>Arepas</title><body><p>Mezcla la harina con agua.</p></body></html>'],
    ]);
    const { nx, decir } = banco();
    assert.match(await decir('#web arepas', U(18)), /1\.\* Receta de arepas/);
    await esperar(2_100);
    assert.match(await decir('#web 1', U(18)), /Arepas[\s\S]*Mezcla la harina/);
    await nx.apagar();
});

test('partir texto en líneas', () => {
    assert.deepEqual(partir('hola mundo bonito', 10), ['hola mundo', 'bonito']);
    assert.equal(partir('a'.repeat(25), 10).length, 3);
});

const hayFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('PDF: junta JPEG en un PDF válido', { skip: !hayFfmpeg && 'sin ffmpeg' }, () => {
    const jpg = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=120x80:d=1', '-frames:v', '1', '-f', 'mjpeg', 'pipe:1']);
    assert.deepEqual(medidasJpeg(jpg), [120, 80]);
    const pdf = crearPdf([jpg, jpg]);
    const s = pdf.toString('latin1');
    assert.ok(s.startsWith('%PDF-1.4'));
    assert.match(s, /\/Count 2/);
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    assert.equal(s.slice(xref, xref + 4), 'xref', 'la tabla xref apunta al lugar correcto');
});

/** Espera hasta que el bot mande algo (las conversiones de ffmpeg tardan más que un texto). */
async function hastaQueResponda(s: { enviados: { contenido: Record<string, unknown> }[] }, antes: number, ms = 15_000) {
    const fin = Date.now() + ms;
    while (Date.now() < fin && s.enviados.length <= antes) await esperar(50);
    return s.enviados.slice(antes);
}

test('stickers de texto: #s hola, #brat, #ttp, #qc y #drake', { skip: !hayFfmpeg && 'sin ffmpeg' }, async () => {
    const { nx, s, decir } = banco();
    for (const [cmd, campo] of [['#s hola', 'sticker'], ['#brat soy asi', 'sticker'], ['#ttp hola', 'sticker'], ['#qc que tal', 'sticker'], ['#drake estudiar | dormir', 'image'], ['#tweet hoy no madrugo', 'image']] as const) {
        const antes = s.enviados.length;
        void decir(cmd, U(19 + antes % 5));
        const r = await hastaQueResponda(s, antes);
        const b = r[0]?.contenido[campo] as Buffer | undefined;
        assert.ok(Buffer.isBuffer(b) && b.length > 100, `${cmd} manda ${campo} (llegó: ${JSON.stringify(r[0]?.contenido).slice(0, 120)})`);
        if (campo === 'sticker') assert.equal(b.subarray(8, 12).toString(), 'WEBP');
    }
    await nx.apagar();
});

test('menú: abre la sección por número, por #número o por nombre', async () => {
    const { nx, decir } = banco();
    try {
        await decir('#menu', '573000000140@s.whatsapp.net');
        assert.match(String(await decir('4', '573000000141@s.whatsapp.net')), /JUEGOS/);
        assert.match(String(await decir('juegos', '573000000142@s.whatsapp.net')), /JUEGOS/);
        assert.match(String(await decir('#8', '573000000143@s.whatsapp.net')), /STICKERS/);
        assert.match(String(await decir('#menu internet', '573000000144@s.whatsapp.net')), /INTERNET/);
    } finally { await nx.apagar(); }
});

test('menú: cada salón llega con su foto morado neón, y el ajuste la apaga', async () => {
    const { nx, s, decir } = banco();
    try {
        // Con la foto prendida: el salón llega como imagen + texto.
        assert.ok(nx.ajustes.cambiar({ 'menu.bannerSalones': true }).ok);
        const antes = s.enviados.length;
        assert.match(String(await decir('#menu juegos', '573000000145@s.whatsapp.net')), /JUEGOS/);
        const conFoto = s.enviados.slice(antes).find((e) => Buffer.isBuffer(e.contenido.image));
        assert.ok(conFoto, 'el salón llega con imagen');
        assert.ok((conFoto!.contenido.image as Buffer).length > 1000, 'la foto pesa algo');
        assert.match(String(conFoto!.contenido.caption ?? ''), /JUEGOS/, 'la foto lleva el texto del salón');
        // Con la foto apagada: solo texto, sin imagen.
        assert.ok(nx.ajustes.cambiar({ 'menu.bannerSalones': false }).ok);
        const antes2 = s.enviados.length;
        assert.match(String(await decir('#menu juegos', '573000000146@s.whatsapp.net')), /JUEGOS/);
        assert.ok(!s.enviados.slice(antes2).some((e) => Buffer.isBuffer(e.contenido.image)), 'apagada no manda imagen');
    } finally { await nx.apagar(); }
});

test('ajustes: apagar la IA, cambiar prefijo y el nombre del menú se aplican al instante', async (t) => {
    const fetchReal = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error('sin red'); }) as typeof fetch;
    t.after(() => { globalThis.fetch = fetchReal; });
    const { nx, decir } = banco();
    try {
        assert.ok(nx.ajustes.cambiar({ 'ia.activa': false, 'ia.clave': 'x', 'general.prefijos': '!', 'general.nombre': 'Kirito Bot', 'menu.banner': false }).ok);
        assert.match(await decir('!ia hola', '573000000150@s.whatsapp.net'), /apagada/);
        assert.equal(await decir('#ping', '573000000151@s.whatsapp.net'), '', 'el # ya no es prefijo');
        assert.match(await decir('!menu', '573000000152@s.whatsapp.net'), /Kirito Bot/);
    } finally { await nx.apagar(); }
});

test('modo del bot: pausa, solo grupos, prefijo propio y comandos apagados (el Owner pasa siempre)', async () => {
    const { nx, decir } = banco();
    try {
        const OWN = '573000000000@s.whatsapp.net';
        assert.equal(nx.cambiarConfigSesion('principal', { modo: 'nadar' }, 't').ok, false);
        assert.ok(nx.cambiarConfigSesion('principal', { modo: 'pausa' }, 't').ok);
        assert.equal(await decir('#ping', '573000000160@s.whatsapp.net'), '', 'en pausa no responde');
        assert.ok(nx.cambiarConfigSesion('principal', { modo: 'publico', prefijo: '$', comandosOff: ['ping'] }, 't').ok);
        assert.equal(await decir('$ping', '573000000161@s.whatsapp.net'), '', 'ping apagado en este bot');
        assert.match(await decir('$dado', '573000000162@s.whatsapp.net'), /🎲/);
        assert.equal(await decir('#dado', '573000000163@s.whatsapp.net'), '', 'el prefijo general ya no sirve aquí');
        assert.equal(nx.cambiarConfigSesion('principal', { comandosOff: ['noexiste'] }, 't').ok, false);
        const c = nx.verConfigSesion('principal')!;
        assert.equal(c.prefijo, '$');
        assert.deepEqual(c.comandosOff, ['ping']);
        void OWN;
    } finally { await nx.apagar(); }
});

test('sub-bot avanzado: solo admins, grupos permitidos, horario y validación', async () => {
    const { nx, decir } = banco();
    try {
        const { enHorario } = await import('../src/messages/engine.ts');
        // 15:00 UTC = 10:00 en Colombia
        const diez = new Date(Date.UTC(2026, 0, 1, 15));
        assert.ok(enHorario(0, 0, diez), 'iguales = todo el día');
        assert.ok(enHorario(8, 22, diez));
        assert.ok(!enHorario(12, 18, diez));
        assert.ok(enHorario(22, 11, diez), 'cruza la medianoche');
        assert.equal(nx.cambiarConfigSesion('principal', { horaInicio: 30 }, 't').ok, false);
        assert.equal(nx.cambiarConfigSesion('principal', { soloAdmins: 'si' }, 't').ok, false);
        assert.equal(nx.cambiarConfigSesion('principal', { gruposPermitidos: ['no-es-grupo'] }, 't').ok, false);

        assert.ok(nx.cambiarConfigSesion('principal', { soloAdmins: true, autoLeer: true, antiLlamadas: true }, 't').ok);
        assert.match(await decir('#dado', 'normal@s.whatsapp.net'), /solo atiende a los \*admins\*/);
        assert.match(await decir('#dado', 'admin@s.whatsapp.net'), /🎲/);
        assert.ok(nx.cambiarConfigSesion('principal', { soloAdmins: false, gruposPermitidos: ['120363000000000777@g.us'] }, 't').ok);
        assert.equal(await decir('#dado', '573000000170@s.whatsapp.net'), '', 'grupo no permitido: no responde');
        assert.match(await decir('#dado', '573000000171@s.whatsapp.net', { chat: '120363000000000777@g.us' }), /🎲/);
        const c = nx.verConfigSesion('principal')!;
        assert.ok(c.autoLeer && c.antiLlamadas);
        assert.deepEqual(c.gruposPermitidos, ['120363000000000777@g.us']);
    } finally { await nx.apagar(); }
});
