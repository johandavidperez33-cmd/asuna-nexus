import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import type { MensajeEntrante } from '../src/messages/engine.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

const log = crearLogger('silent');
let n = 0;
function msg(texto: string, de = '573000000009@s.whatsapp.net', chat = '120363000000000001@g.us', id = 'M' + ++n): MensajeEntrante {
    return { key: { id, remoteJid: chat, participant: chat.endsWith('@g.us') ? de : undefined, fromMe: false }, pushName: 'Prueba', message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) };
}
function preparar() {
    const nexus = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), REGISTROS, log);
    return nexus;
}
const textos = (s: SocketFalso) => s.enviados.map((e) => e.contenido.text).filter(Boolean) as string[];

test('responde #ping y no responde a mensajes sin prefijo ni a comandos inexistentes', async () => {
    const nx = preparar();
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('hola'));
    nx.mensajes.recibir('principal', s, msg('#noexiste'));
    nx.mensajes.recibir('principal', s, msg('#ping'));
    await esperar(30);
    const t = textos(s);
    assert.equal(t.length, 1);
    assert.match(t[0]!, /Pong/);
    await nx.apagar();
});

test('el mismo mensaje recibido por 2 bots del grupo se responde UNA vez', async () => {
    const nx = preparar();
    const a = new SocketFalso(), b = new SocketFalso();
    const m = msg('#ping');
    nx.mensajes.recibir('principal', a, m);
    nx.mensajes.recibir('sb-1', b, m);
    await esperar(30);
    assert.equal(textos(a).length + textos(b).length, 1);
    assert.equal(nx.mensajes.estadisticas.duplicados, 1);
    await nx.apagar();
});

test('comando de Owner: un usuario normal no puede, el Owner sí', async () => {
    const nx = preparar();
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('#estado'));
    nx.mensajes.recibir('principal', s, msg('#estado', '573000000001@s.whatsapp.net'));
    await esperar(30);
    const t = textos(s);
    assert.match(t[0]!, /Solo el \*Owner\*/);
    assert.match(t[1]!, /Estado de Asuna Nexus/);
    assert.doesNotMatch(t.join(' '), /undefined|NaN|\[object Object\]/);
    await nx.apagar();
});

test('límite por usuario y espera entre usos', async () => {
    const nx = preparar();
    const s = new SocketFalso();
    for (let i = 0; i < 3; i++) nx.mensajes.recibir('principal', s, msg('#ping'));
    await esperar(30);
    const t = textos(s);
    assert.equal(t.filter((x) => /Pong/.test(x)).length, 1, 'solo un Pong');
    assert.equal(t.filter((x) => /Espera \*\d+ s\*/.test(x)).length, 2);
    for (let i = 0; i < 20; i++) nx.mensajes.recibir('principal', s, msg('#menu', '573000000010@s.whatsapp.net'));
    await esperar(30);
    assert.ok(nx.mensajes.estadisticas.limitados > 0, 'el spam se limita');
    await nx.apagar();
});

test('economía: daily una vez al día y el saldo nunca es raro', async () => {
    const nx = preparar();
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('#daily', '573000000011@s.whatsapp.net', '573000000011@s.whatsapp.net'));
    await esperar(20);
    nx.mensajes.recibir('principal', s, msg('#daily', '573000000011@s.whatsapp.net', '573000000011@s.whatsapp.net'));
    await esperar(20);
    nx.mensajes.recibir('principal', s, msg('#balance', '573000000011@s.whatsapp.net', '573000000011@s.whatsapp.net'));
    await esperar(20);
    const t = textos(s);
    assert.match(t[0]!, /Reclamaste \*¥30\.000\*/);
    assert.match(t[1]!, /Ya reclamaste/);
    assert.match(t[2]!, /¥30\.000/);
    await nx.apagar();
});

test('#code crea el sub-bot y entrega el código de vinculación', async () => {
    const sockets: SocketFalso[] = [];
    const nx = new Nexus(configPrueba(dirTemporal()), async () => {
        const s = new SocketFalso(); sockets.push(s); setTimeout(() => s.pedirQr(), 5); return s;
    }, REGISTROS, log);
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('#code', '573000000012@s.whatsapp.net'));
    await esperar(80);
    const t = textos(s);
    assert.ok(t.includes('ABCD1234'), 'el código va solo en un mensaje, fácil de copiar');
    const boton = s.enviados.find((e) => e.contenido.interactive)?.contenido.interactive as { nativeFlow: { buttons: { type: string; code: string }[] } };
    assert.deepEqual(boton.nativeFlow.buttons[0], { type: 'cta_copy', text: '📋 Copiar código', code: 'ABCD1234' });
    const lista = nx.listarSesiones({}) as { items: { tipo: string; numero: string }[] };
    assert.equal(lista.items.filter((x) => x.tipo === 'subbot').length, 1);
    assert.equal(lista.items[0]!.numero.includes('573000000012'), false, 'el número sale tapado');
    await nx.apagar();
});

test('#code con id @lid usa el teléfono real (participantAlt), no el id interno', async () => {
    const sockets: SocketFalso[] = [];
    const nx = new Nexus(configPrueba(dirTemporal()), async () => {
        const s = new SocketFalso(); sockets.push(s); setTimeout(() => s.pedirQr(), 5); return s;
    }, REGISTROS, log);
    const s = new SocketFalso();
    const m = msg('#code', '123456789012345@lid');
    m.key.participantAlt = '573000000013@s.whatsapp.net';
    nx.mensajes.recibir('principal', s, m);
    await esperar(80);
    assert.ok(textos(s).includes('ABCD1234'));
    assert.deepEqual(sockets.flatMap((x) => x.codigosPedidos), ['573000000013'], 'el código se pide para el teléfono, no para el @lid');
    await nx.apagar();
});

test('#code con @lid sin teléfono visible pide el número y lo usa', async () => {
    const sockets: SocketFalso[] = [];
    const nx = new Nexus(configPrueba(dirTemporal()), async () => {
        const s = new SocketFalso(); sockets.push(s); setTimeout(() => s.pedirQr(), 5); return s;
    }, REGISTROS, log);
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('#code', '123456789012345@lid'));
    await esperar(80);
    assert.ok(textos(s).some((t) => t.includes('no me deja ver tu número')));
    assert.equal(sockets.flatMap((x) => x.codigosPedidos).length, 0, 'no pide un código que nunca vincularía');
    nx.mensajes.recibir('principal', s, msg('#code +57 300 000 0014', '123456789012345@lid'));
    await esperar(80);
    assert.deepEqual(sockets.flatMap((x) => x.codigosPedidos), ['573000000014']);
    await nx.apagar();
});

test('un plugin que explota no tumba el motor y responde amable', async () => {
    const nx = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), [
        ...REGISTROS,
        { ficha: { id: 'roto', version: '0.0.1', nombres: ['roto'], descripcion: 'x', uso: 'roto', categoria: 'x', permiso: 'todos', timeoutMs: 1000, prioridad: 2 },
          cargar: async () => ({ ejecutar: async () => { throw new Error('boom'); } }) },
    ], log);
    const s = new SocketFalso();
    for (let i = 0; i < 5; i++) nx.mensajes.recibir('principal', s, msg('#roto', `5730000001${i}0@s.whatsapp.net`));
    await esperar(50);
    nx.mensajes.recibir('principal', s, msg('#roto', '573000000199@s.whatsapp.net'));
    await esperar(20);
    const t = textos(s);
    assert.match(t[0]!, /Algo falló/);
    assert.match(t.at(-1)!, /en revisión por fallos/, 'tras 5 fallos queda en cuarentena');
    nx.mensajes.recibir('principal', s, msg('#ping'));
    await esperar(20);
    assert.match(textos(s).at(-1)!, /Pong/, 'los demás comandos siguen funcionando');
    await nx.apagar();
});

test('#code solo en grupos elegidos: fuera de ellos no da código', async () => {
    const nx = new Nexus(configPrueba(dirTemporal()), async () => { const s = new SocketFalso(); setTimeout(() => s.pedirQr(), 5); return s; }, REGISTROS, log);
    nx.ajustes.cambiar({ 'subbots.soloGrupos': true });
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('#code', '573000000013@s.whatsapp.net'));
    await esperar(80);
    assert.match(textos(s).join('\n'), /no se pueden crear sub-bots/);
    await nx.apagar();
});
