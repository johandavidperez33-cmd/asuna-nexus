import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConexionSesion, clasificarCierre, type EstadoConexion } from '../src/sessions/connection.ts';
import { SocketFalso, esperar } from './falso.ts';

function crear(maxFallos = 3) {
    const sockets: SocketFalso[] = [];
    const c = new ConexionSesion('s1', async () => { const s = new SocketFalso(); sockets.push(s); return s; },
        { baseMs: 5, maxMs: 20, maxFallos, timeoutConexionMs: 1000, azar: () => 1 });
    const estados: EstadoConexion[] = [];
    c.on('estado', (a) => estados.push(a));
    return { c, sockets, estados };
}

test('clasifica los códigos de cierre de WhatsApp', () => {
    assert.deepEqual(clasificarCierre(401), { tipo: 'final', estado: 'cerrada_sesion' });
    assert.deepEqual(clasificarCierre(440), { tipo: 'final', estado: 'reemplazada' });
    assert.deepEqual(clasificarCierre(403), { tipo: 'final', estado: 'bloqueada' });
    assert.deepEqual(clasificarCierre(515), { tipo: 'reintentar', inmediato: true });
    assert.deepEqual(clasificarCierre(428), { tipo: 'reintentar', inmediato: false });
    assert.deepEqual(clasificarCierre(undefined), { tipo: 'reintentar', inmediato: false });
});

test('abre, se cae por la red y se reconecta sola', async () => {
    const { c, sockets, estados } = crear();
    await c.iniciar();
    sockets[0]!.abrir();
    assert.equal(c.estado, 'abierta');
    sockets[0]!.cerrar(428);
    assert.equal(c.estado, 'reconectando');
    assert.ok(sockets[0]!.terminado, 'el socket viejo se cierra');
    await esperar(40);
    assert.equal(sockets.length, 2, 'creó un socket nuevo');
    sockets[1]!.abrir();
    assert.equal(c.estado, 'abierta');
    assert.deepEqual(estados, ['conectando', 'abierta', 'reconectando', 'conectando', 'abierta']);
    c.detener();
});

test('si el dueño cerró la sesión (401), NO reintenta', async () => {
    const { c, sockets } = crear();
    await c.iniciar();
    sockets[0]!.abrir();
    sockets[0]!.cerrar(401);
    await esperar(40);
    assert.equal(c.estado, 'cerrada_sesion');
    assert.equal(sockets.length, 1);
});

test('tras muchos fallos seguidos pasa a cuarentena (no reintenta para siempre)', async () => {
    const { c, sockets } = crear(3);
    await c.iniciar();
    for (let i = 0; i < 3; i++) {
        sockets[i]!.cerrar(503);
        await esperar(40);
    }
    assert.equal(c.estado, 'cuarentena');
    const n = sockets.length;
    await esperar(60);
    assert.equal(sockets.length, n, 'no crea más sockets');
    await c.iniciar();
    assert.equal(c.estado, 'conectando', 'el administrador puede reintentar a mano');
    c.detener();
});

test('detener suelta el socket y cancela el reintento pendiente', async () => {
    const { c, sockets } = crear();
    await c.iniciar();
    sockets[0]!.cerrar(408);
    c.detener();
    await esperar(40);
    assert.equal(c.estado, 'detenida');
    assert.equal(sockets.length, 1);
    assert.equal(sockets[0]!.ev.listenerCount('connection.update'), 0, 'sin listeners colgados');
});

test('reinicio requerido (515, normal tras vincular) reconecta sin esperar', async () => {
    const { c, sockets } = crear();
    await c.iniciar();
    sockets[0]!.pedirQr();
    assert.equal(c.estado, 'esperando_vinculo');
    assert.equal(await c.pedirCodigoVinculo('573000000002'), 'ABCD1234');
    sockets[0]!.cerrar(515);
    await esperar(5);
    assert.equal(sockets.length, 2);
    c.detener();
});
