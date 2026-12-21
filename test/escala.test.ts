// Varios procesos con la misma base, recuperación tras caídas y aislamiento de fallos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Nexus } from '../src/nexus.ts';
import type { Config } from '../src/config.ts';
import { Gobernador } from '../src/core/governor.ts';
import { crearLogger } from '../src/core/logger.ts';
import { cuentaLectura } from '../src/cliente/cuentas.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { adelgazarReintentos, crearCaches, fabricaBaileys } from '../src/sessions/baileys.ts';
import { ConexionSesion } from '../src/sessions/connection.ts';
import { TejidoSesiones } from '../src/sessions/fabric.ts';
import { Almacen } from '../src/storage/db.ts';
import { banco } from './banco.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

const log = crearLogger('silent');
const opciones = { baseMs: 5, maxMs: 20, maxFallos: 2, timeoutConexionMs: 1000 };

function nodo(dir: string, id: string, extra: { max?: number; rol?: 'completo' | 'trabajador'; arriendoMs?: number } = {}) {
    const db = new Almacen(dir), sockets = new Map<string, SocketFalso>();
    const gob = new Gobernador({ presupuestoMB: 1e6, reservaSistemaMB: 0, lagAltoMs: 1e6, intervaloMs: 1e6, historial: 10 });
    const t = new TejidoSesiones(db, async (s) => { const k = new SocketFalso(); sockets.set(s, k); setImmediate(() => k.abrir()); return k; }, gob, log,
        { nodoId: id, arranquesPorSegundo: 10_000, reconexionesPorSegundo: 10_000, arriendoMs: extra.arriendoMs ?? 60_000, rol: extra.rol, maxSesiones: extra.max, conexion: { ...opciones } });
    return { db, t, sockets, abiertas: () => t.resumenEstados().abierta ?? 0, cerrar: () => { t.apagar(); db.cerrar(); } };
}
const sembrar = (db: Almacen, n: number) => db.transaccion(() => { for (let i = 0; i < n; i++) db.crearSesion({ id: `sb-${i}`, tipo: 'subbot', numero: String(573200000000 + i), dueno: 'x' }); });

test('nodos: se reparten las sesiones por su tope y ninguna se abre dos veces', async () => {
    const dir = dirTemporal(), a = nodo(dir, 'a', { max: 6 }), b = nodo(dir, 'b', { max: 100, rol: 'trabajador' });
    a.db.crearSesion({ id: 'principal', tipo: 'principal', numero: '', dueno: 'owner' });
    sembrar(a.db, 20);
    b.t.iniciarTodas(); // el trabajador llega primero y aun así no toca el principal
    a.t.iniciarTodas();
    await esperar(60);
    assert.equal(b.sockets.has('principal'), false);
    assert.equal(a.sockets.has('principal'), true);
    assert.equal(a.abiertas() + b.abiertas(), 21);
    assert.equal([...a.sockets.keys()].filter((k) => b.sockets.has(k)).length, 0);
    a.cerrar(); b.cerrar();
});

test('nodo caído: otro retoma sus sesiones; el nodo vivo las conserva con un solo latido', async () => {
    const dir = dirTemporal(), a = nodo(dir, 'a', { arriendoMs: 150 });
    sembrar(a.db, 10);
    a.db.latido('muerto', 'trabajador', -1, 5, 0);
    for (let i = 0; i < 5; i++) { a.db.tomarArriendo(`sb-${i}`, 'muerto', 100); a.db.actualizarSesion(`sb-${i}`, { estado: 'abierta' }); }
    a.t.iniciarTodas();
    await esperar(50);
    assert.equal(a.abiertas(), 5, 'las del otro nodo aún tienen arriendo');
    await esperar(400);
    assert.equal(a.abiertas(), 10, 'venció: las recuperó');
    const b = nodo(dir, 'b');
    assert.equal(b.db.tomarArriendo('sb-7', 'b', 1000), false, 'el latido mantiene arriendos cuya fecha propia ya pasó');
    b.cerrar(); a.cerrar();
});

test('si otro nodo se queda con una sesión, aquí se cierra sin alterar su estado', async () => {
    const dir = dirTemporal(), a = nodo(dir, 'a');
    sembrar(a.db, 2);
    a.t.iniciarTodas();
    await esperar(300);
    a.db.db.prepare("UPDATE arriendos SET nodo = 'b' WHERE sesion = 'sb-0'").run();
    a.db.latido('b', 'trabajador', 60_000, 1, 0);
    a.t.latir();
    assert.equal(a.t.conexion('sb-0'), undefined);
    assert.ok(a.sockets.get('sb-0')!.terminado);
    assert.equal(a.db.sesion('sb-0')!.estado, 'abierta');
    assert.ok(a.t.estaAbierta('sb-0'), 'se ve abierta en el otro nodo');
    assert.equal(a.t.nodoRemoto('sb-0'), 'b');
    assert.equal(a.abiertas(), 1);
    a.cerrar();
});

test('nodo pasado de su tope: entrega sobrantes solo si hay quien los reciba', async () => {
    const dir = dirTemporal(), a = nodo(dir, 'a', { max: 3, arriendoMs: 60 });
    sembrar(a.db, 3);
    a.t.iniciarTodas();
    await esperar(30);
    a.db.crearSesion({ id: 'sb-nuevo', tipo: 'subbot', numero: '573299999999', dueno: 'x' });
    await a.t.reiniciar('sb-nuevo', 'prueba');
    await esperar(150);
    assert.equal(a.abiertas(), 4, 'sin otro nodo se quedan todas');
    const b = nodo(dir, 'b', { arriendoMs: 60 });
    b.t.iniciarTodas();
    await esperar(400);
    assert.equal(a.abiertas(), 3);
    assert.equal(b.abiertas(), 1);
    a.cerrar(); b.cerrar();
});

test('apagado ordenado: al volver se abren las que estaban abiertas y no las detenidas por el dueño', async () => {
    const dir = dirTemporal(), a = nodo(dir, 'a');
    sembrar(a.db, 5);
    a.t.iniciarTodas();
    await esperar(30);
    a.t.detener('sb-0', 'prueba');
    a.cerrar();
    const b = nodo(dir, 'b');
    assert.equal(b.db.sesion('sb-1')!.estado, 'reconectando');
    assert.equal(b.db.contarArriendos('a'), 0);
    b.t.iniciarTodas();
    await esperar(30);
    assert.equal(b.abiertas(), 4);
    b.cerrar();
});

test('corte largo de internet: una sesión vinculada sale sola de la cuarentena', async () => {
    let hayRed = true;
    const c = new ConexionSesion('s', async () => {
        const s = new SocketFalso();
        setImmediate(() => { if (hayRed) s.abrir(); else s.cerrar(408); });
        return s;
    }, { ...opciones, azar: () => 0.5 });
    await c.iniciar();
    await esperar(10);
    hayRed = false;
    const visto = new Set<string>();
    c.on('estado', (e) => visto.add(e));
    (c.socket as SocketFalso).cerrar(428);
    await esperar(80);
    assert.ok(visto.has('cuarentena'));
    hayRed = true;
    await esperar(120);
    assert.equal(c.estado, 'abierta');
    c.detener();
});

test('si crear el socket se cuelga, vence el tiempo, se reintenta y el socket tardío se cierra', async () => {
    const tarde = new SocketFalso();
    let soltar!: () => void, n = 0;
    const c = new ConexionSesion('s', () => ++n === 1 ? new Promise((ok) => { soltar = () => ok(tarde); }) : Promise.resolve(new SocketFalso()), { ...opciones, timeoutConexionMs: 20, maxFallos: 50 });
    void c.iniciar();
    await esperar(70);
    assert.ok(n >= 2, 'reintentó');
    soltar();
    await esperar(5);
    assert.ok(tarde.terminado);
    c.detener();
});

test('reconexiones en fila: un corte general no reconecta todo a la vez', async () => {
    const dir = dirTemporal(), db = new Almacen(dir);
    const gob = new Gobernador({ presupuestoMB: 1e6, reservaSistemaMB: 0, lagAltoMs: 1e6, intervaloMs: 1e6, historial: 10 });
    const vivos: SocketFalso[] = [];
    const t = new TejidoSesiones(db, async () => { const s = new SocketFalso(); vivos.push(s); setImmediate(() => s.abrir()); return s; }, gob, log,
        { nodoId: 'a', arranquesPorSegundo: 10_000, reconexionesPorSegundo: 50, arriendoMs: 60_000, conexion: { ...opciones } });
    sembrar(db, 40);
    t.iniciarTodas();
    await esperar(60);
    assert.equal(vivos.length, 40);
    for (const s of [...vivos]) s.cerrar(428);
    await esperar(200);
    assert.ok(vivos.length - 40 <= 14, `reconectó ${vivos.length - 40} en 0,2 s`);
    await esperar(900);
    assert.equal(t.resumenEstados().abierta, 40);
    t.apagar(); db.cerrar();
});

test('órdenes y configuración llegan al proceso que tiene la sesión', async () => {
    const dir = dirTemporal(), sockets = new Map<string, SocketFalso>();
    const crear = (id: string, rol: Config['rol'], max = 0) => {
        const cfg = configPrueba(dir, { nodoId: id, rol }); cfg.recursos.maxSesiones = max;
        return new Nexus(cfg, async (s) => { const k = new SocketFalso(); sockets.set(id + ':' + s, k); setImmediate(() => k.abrir()); return k; }, REGISTROS, log);
    };
    const a = crear('a', 'completo', 1), b = crear('b', 'trabajador');
    try {
        sembrar(a.db, 1);
        a.db.db.exec("INSERT INTO subbots_previos VALUES ('sb-0')");
        a.iniciar(); b.iniciar();
        await esperar(300);
        const s = sockets.get('b:sb-0')!;
        assert.ok(s && !sockets.has('a:sb-0'));
        await assert.rejects(a.crearSubbot('573200000000', 'x'), { codigo: 'ya_vinculado' });
        const ping = async () => {
            const n = s.enviados.length;
            s.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { id: 'P' + Math.random(), remoteJid: '573000000055@s.whatsapp.net', fromMe: false }, message: { conversation: '#ping' }, messageTimestamp: Math.floor(Date.now() / 1000) }] });
            await esperar(60);
            return s.enviados.length - n;
        };
        assert.ok(await ping() > 0);
        assert.ok(a.cambiarConfigSesion('sb-0', { modo: 'pausa' }, 'prueba').ok);
        await b.revisarNodo();
        assert.equal(await ping(), 0, 'la pausa puesta en a se respeta en b');
        assert.ok(await a.accionSesion('sb-0', 'detener', 'prueba'));
        assert.equal(s.terminado, false);
        await b.revisarNodo();
        assert.equal(s.terminado, true);
        assert.equal(a.db.sesion('sb-0')!.activa, 0);
    } finally { await a.apagar(); await b.apagar(); }
});

test('un evento que falla en una sesión no afecta al proceso ni a las demás', async () => {
    const { nx } = banco();
    try {
        const sock = new SocketFalso();
        nx.sesiones.emit('socket', 'principal', sock);
        assert.doesNotThrow(() => sock.ev.emit('messages.upsert', { type: 'notify', messages: null }));
        assert.doesNotThrow(() => sock.ev.emit('group-participants.update', null));
    } finally { await nx.apagar(); }
});

test('con cientos de sub-bots, cada dueño sigue encontrando el suyo', async () => {
    const { nx, decir } = banco();
    try {
        sembrar(nx.db, 400);
        nx.db.crearSesion({ id: 'sb-zzz', tipo: 'subbot', numero: '573000000090', dueno: '99887766@lid' });
        assert.match(await decir('#subbot off todo', '573000000090@s.whatsapp.net'), /apagado en todos lados/);
        assert.equal(nx.mensajes.configSesion('sb-zzz').modo, 'pausa');
    } finally { await nx.apagar(); }
});

test('avisos pendientes: solo quien falta, sin que los agotados tapen a los demás', () => {
    const db = new Almacen(dirTemporal());
    sembrar(db, 63);
    const base = (i: number) => ({ numero: String(573200000000 + i), dueno: 'x', fase: 'pendiente' });
    for (let i = 0; i < 60; i++) db.guardarDato('cliente', `sb-${i}`, { ...base(i), entrega: { veces: 3, siguiente: 0 }, avisoWeb: { veces: 3, siguiente: 0 } });
    db.guardarDato('cliente', 'sb-60', { ...base(60), fase: 'activa' });
    db.guardarDato('cliente', 'sb-61', base(61));
    db.guardarDato('cliente', 'sb-62', { ...base(62), avisoWeb: { veces: 1, siguiente: 0, lista: true } });
    assert.deepEqual(db.clientesPorAvisar(true).sort(), ['sb-61', 'sb-62']);
    assert.deepEqual(db.clientesPorAvisar(false), ['sb-61']);
    db.cerrar();
});

test('la lectura rápida de cuentas ve al instante los cambios, también los deshechos', () => {
    const db = new Almacen(dirTemporal());
    sembrar(db, 1);
    db.guardarDato('cliente', 'sb-0', { fase: 'pendiente', grupos: { g: { fotoEntrada: 'x', entrada: 'hola' } } });
    assert.equal(cuentaLectura(db, 'sb-0')!.fase, 'pendiente');
    assert.equal(cuentaLectura(db, 'sb-0')!.grupos!.g!.fotoEntrada, undefined);
    assert.throws(() => db.transaccion(() => { db.guardarDato('cliente', 'sb-0', { fase: 'activa' }); assert.equal(cuentaLectura(db, 'sb-0')!.fase, 'activa'); throw Error('no'); }));
    assert.equal(cuentaLectura(db, 'sb-0')!.fase, 'pendiente');
    db.borrarSesion('sb-0');
    assert.equal(cuentaLectura(db, 'sb-0'), null);
    db.cerrar();
});

test('Baileys real: el ajuste de memoria conserva el conteo de reintentos y cerrar guarda las credenciales', async () => {
    const dir = dirTemporal(), llave = Buffer.alloc(32, 7);
    const crear = () => fabricaBaileys(dir, crearCaches(), log, llave, { autoConnect: false, version: [2, 3000, 1] } as never)('s1');
    const s = await crear() as any;
    const g = s.messageRetryManager;
    assert.equal(g.retryCounters.max, 1000, 'si falla aquí, Baileys cambió por dentro: revisar adelgazarReintentos');
    assert.equal(adelgazarReintentos(s), 0, 'solo una vez');
    for (let i = 1; i <= 5; i++) assert.deepEqual(g.tryIncrement('m'), { proceed: true, count: i });
    assert.equal(g.tryIncrement('m').proceed, false);
    s.authState.creds.registered = true; // cambio de última hora, sin evento
    const antes = s.authState.creds.registrationId;
    await s.end();
    const otra = await crear() as any;
    assert.equal(otra.authState.creds.registrationId, antes);
    assert.equal(otra.authState.creds.registered, true);
    await otra.end();
});
