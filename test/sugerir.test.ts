import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distancia, objetoTienda, pareceComando, sugerirComando } from '../src/plugins/sugerir.ts';
import { TIENDA } from '../src/plugins/builtin/economia.ts';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import type { MensajeEntrante } from '../src/messages/engine.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

const NOMBRES = REGISTROS.flatMap((r) => r.ficha.nombres);

test('distancia: cambios, letras de más o de menos y letras volteadas', () => {
    assert.equal(distancia('daily', 'daily', 2), 0);
    assert.equal(distancia('dialy', 'daily', 2), 1);
    assert.equal(distancia('stiker', 'sticker', 2), 1);
    assert.equal(distancia('blance', 'balance', 2), 1);
    assert.equal(distancia('abcdefgh', 'z', 2), 3, 'corta en cuanto se pasa');
});

test('sugiere el comando correcto cuando se escribe mal', () => {
    for (const [mal, bien] of [['dayli', 'daily'], ['dily', 'daily'], ['balnce', 'balance'], ['pnig', 'ping'], ['mnu', 'menu'],
        ['wiafu', 'waifu'], ['plya', 'play'], ['pingg', 'ping'], ['robr', 'robar'], ['MENU', 'menu'], ['ruleta', 'ruletarusa']] as const) {
        assert.ok(sugerirComando(mal, NOMBRES).includes(bien), `${mal} → ${bien}: ${sugerirComando(mal, NOMBRES)}`);
    }
});

test('no sugiere nada para charla normal ni para cosas raras', () => {
    for (const t of ['hola', 'jaja', 'jajaja', 'xd', 'si', 'ok', 'q', 'buenas', 'gracias', 'noexiste', '...', '!!', '13', 'a'.repeat(40)]) {
        assert.deepEqual(sugerirComando(t, NOMBRES), [], t);
    }
});

const log = crearLogger('silent');
let n = 0;
function msg(texto: string, de = '573000000009@s.whatsapp.net', chat = '120363000000000001@g.us', id = 'S' + ++n): MensajeEntrante {
    return { key: { id, remoteJid: chat, participant: chat.endsWith('@g.us') ? de : undefined, fromMe: false }, pushName: 'Prueba', message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) };
}
const textos = (s: SocketFalso) => s.enviados.map((e) => e.contenido.text).filter(Boolean) as string[];

test('en WhatsApp: #dayli responde "¿Quisiste decir #daily?" y la charla no recibe respuesta', async () => {
    const nx = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), REGISTROS, log);
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('#dayli'));
    nx.mensajes.recibir('principal', s, msg('.jaja'));
    nx.mensajes.recibir('principal', s, msg('...'));
    nx.mensajes.recibir('principal', s, msg('# hola'));
    nx.mensajes.recibir('principal', s, msg('!stiker2 hola', '573000000008@s.whatsapp.net'));
    await esperar(30);
    const t = textos(s);
    assert.equal(t.length, 2, t.join(' | '));
    assert.match(t[0]!, /\*#dayli\* no existe/);
    assert.match(t[0]!, /¿Quisiste decir \*#daily\*\?/);
    assert.match(t[1]!, /\*!sticker\*|\*!stiker\*/);
    assert.doesNotMatch(t[1]!, /stiker\*.*sticker\*|sticker\*.*stiker\*/, 'el mismo comando no se repite');
    await nx.apagar();
});

test('no sugiere comandos del Owner a un usuario normal y responde UNA vez con 2 bots', async () => {
    const nx = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), REGISTROS, log);
    const a = new SocketFalso(), b = new SocketFalso();
    nx.mensajes.recibir('principal', a, msg('#estdo'));
    const m = msg('#pnig', '573000000007@s.whatsapp.net');
    nx.mensajes.recibir('principal', a, m);
    nx.mensajes.recibir('sb-1', b, m);
    await esperar(30);
    const t = [...textos(a), ...textos(b)];
    assert.doesNotMatch(t.join(' '), /#estado/);
    assert.equal(t.filter((x) => /#ping/.test(x)).length, 1);
    await nx.apagar();
});

test('todos los objetos de la tienda se reconocen, con su emoji', () => {
    for (const [nombre, o] of Object.entries(TIENDA)) assert.deepEqual(objetoTienda(nombre), { nombre, emoji: o.emoji });
    assert.equal(objetoTienda('Poción')?.nombre, 'pocion');
    assert.equal(objetoTienda('constructor'), undefined);
});

test('pareceComando: palabras sí; risas, saludos y signos no', () => {
    for (const t of ['noexiste', 'fotos', 'xyzabc']) assert.ok(pareceComando(t), t);
    for (const t of ['hola', 'jaja', 'jajaja', 'xd', 'xddd', 'ok', 'gracias', '...', '!!', '13', '50mil', 'siiii', 'a'.repeat(40)]) assert.ok(!pareceComando(t), t);
});

test('en WhatsApp: .escudo explica cómo comprarlo y un comando inventado recibe aviso', async () => {
    const nx = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), REGISTROS, log);
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('.escudo', '573000000011@s.whatsapp.net'));
    nx.mensajes.recibir('principal', s, msg('.zzqwrtk', '573000000012@s.whatsapp.net'));
    nx.mensajes.recibir('principal', s, msg('.jajaja', '573000000013@s.whatsapp.net'));
    await esperar(30);
    const t = textos(s);
    assert.equal(t.length, 2, t.join(' | '));
    assert.match(t[0]!, /\*\.comprar escudo\*/);
    assert.match(t[1]!, /\*\.zzqwrtk\* no existe/);
    assert.doesNotMatch(t[1]!, /Quisiste|undefined/);
    await nx.apagar();
});
