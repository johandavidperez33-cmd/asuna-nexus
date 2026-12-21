import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { cliente } from '../src/cliente/api.ts';
import { Cuentas, cuenta } from '../src/cliente/cuentas.ts';
import { enviarApp, pedirReenvio } from '../src/cliente/entrega.ts';
import { crearLogger } from '../src/core/logger.ts';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

const numero = '573000000021';
const jid = numero + '@s.whatsapp.net';
const APK = Buffer.from('apk de prueba');

async function montar(t: TestContext, sha = createHash('sha256').update(APK).digest('hex')) {
    const dir = dirTemporal(), archivo = path.join(dir, 'prueba.apk');
    fs.writeFileSync(archivo, APK);
    const env = { APK_CLIENTE: archivo, SHA256_CLIENTE: sha, PILOTO_VALIDADO: 'si' };
    const previo = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
    Object.assign(process.env, env);
    const sockets = new Map<string, SocketFalso>(), todos: SocketFalso[] = [];
    const nx = new Nexus(configPrueba(dir), async id => {
        const s = new SocketFalso(); sockets.set(id, s); todos.push(s); return s;
    }, REGISTROS, crearLogger('silent'));
    const server = cliente(nx, 'a'.repeat(32), 0).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
        server.close(); await nx.apagar();
        for (const [k, v] of Object.entries(previo)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    });
    nx.db.crearSesion({ id: 'principal', tipo: 'principal', numero: '573000000099', dueno: 'owner' });
    await nx.sesiones.reiniciar('principal', 'prueba');
    const principal = sockets.get('principal')!;
    const vincular = async () => {
        const pedido = nx.sesiones.crearSubbot(numero, 'titular', 2000);
        await esperar(10);
        const id = nx.db.sesionPorNumero(numero)!.id, s = sockets.get(id)!;
        s.pedirQr();
        await pedido;
        s.user = { id: numero + ':3@s.whatsapp.net' };
        s.abrir();
        await esperar(20);
        return { id, s };
    };
    const ping = async (s: SocketFalso) => {
        const antes = s.enviados.length;
        s.ev.emit('messages.upsert', { type: 'notify', messages: [{
            key: { remoteJid: '573000000055@s.whatsapp.net', id: 'M' + Math.random(), fromMe: false },
            message: { conversation: '#ping' }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: 'Ana',
        }] });
        await esperar(60);
        return s.enviados.length - antes;
    };
    // El APK sale del propio sub-bot; el oficial nunca le escribe a quien se vincula.
    const apks = () => {
        assert.equal(principal.enviados.length, 0, 'el bot oficial no envía nada');
        return todos.flatMap(s => s.enviados.filter(e => e.contenido.document));
    };
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    let token = '';
    const post = async (accion: string, datos = {}) => (await fetch(`http://127.0.0.1:${addr.port}/cliente/api`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ accion, ...datos }),
    })).json() as Promise<any>;
    const activar = async () => {
        const { solicitud } = await post('registro', { numero: '+' + numero, pin: '0001' });
        const codigo = String(sockets.get(nx.db.sesionPorNumero(numero)!.id)!.enviados.at(-1)!.contenido.text).match(/\d{6}/)![0];
        token = (await post('verificar', { numero: '+' + numero, solicitud, codigo })).token;
        return post('activar');
    };
    return { nx, sockets, principal, vincular, ping, apks, activar };
}

test('al vincularse llega el APK solo y una vez; el sub-bot calla hasta que lo activan', async t => {
    const { nx, principal, vincular, ping, apks, activar } = await montar(t);
    principal.abrir();
    const { id, s } = await vincular();
    assert.equal(apks().length, 1);
    assert.equal(apks()[0]!.jid, jid);
    assert.deepEqual(apks()[0]!.contenido.document, APK);
    assert.equal(await ping(s), 0, 'pendiente: no responde');
    s.abrir();
    await esperar(20);
    assert.equal(apks().length, 1, 'no se repite');
    Object.assign(s, { groupFetchAllParticipating: async () => ({ g: { id: 'g1@g.us', subject: 'Mi grupo' } }) });
    assert.equal((await activar()).activa, true);
    await esperar(10);
    assert.equal(nx.gruposDeBot(id)?.[0]?.nombre, 'Mi grupo', 'sus grupos se cargan al activar');
    assert.ok(await ping(s) > 0, 'activo: responde');
});

test('un sub-bot anterior al registro que se vuelve a vincular recibe el APK y espera activación', async t => {
    const { nx, principal, vincular, ping, apks, activar } = await montar(t);
    principal.abrir();
    nx.db.crearSesion({ id: 'sb-previo', tipo: 'subbot', numero, dueno: 'titular' });
    nx.db.db.prepare('INSERT INTO subbots_previos VALUES (?)').run('sb-previo');
    nx.db.actualizarSesion('sb-previo', { estado: 'cerrada_sesion' });
    const { id, s } = await vincular();
    assert.equal(id, 'sb-previo');
    assert.equal(cuenta(nx.db, id)?.fase, 'pendiente');
    assert.equal(apks().length, 1);
    assert.equal(await ping(s), 0);
    assert.equal((await activar()).activa, true);
    assert.ok(await ping(s) > 0);
});

test('un sub-bot anterior que solo se reconecta sigue funcionando sin registro', async t => {
    const { nx, sockets, principal, ping, apks } = await montar(t);
    principal.abrir();
    nx.db.crearSesion({ id: 'sb-previo', tipo: 'subbot', numero, dueno: 'titular' });
    nx.db.db.prepare('INSERT INTO subbots_previos VALUES (?)').run('sb-previo');
    await nx.sesiones.reiniciar('sb-previo', 'prueba');
    const falso = sockets.get('sb-previo')!;
    falso.abrir();
    assert.ok(await ping(falso) > 0);
    assert.equal(apks().length, 0);
});

test('no depende del bot principal; si el envío falla o el sub-bot se cae, sale cuando vuelve', async t => {
    const { nx, sockets, vincular, apks } = await montar(t);
    const { id, s } = await vincular();
    assert.equal(apks().length, 1, 'el principal ni siquiera está conectado');
    assert.equal(apks()[0]!.jid, jid);
    // Pide la app otra vez, pero justo está desconectado: no se gasta el intento y llega al volver.
    s.cerrar(428);
    await esperar(20);
    assert.equal(pedirReenvio(nx.db, numero), true);
    assert.equal(pedirReenvio(nx.db, numero), false, 'máximo cada 2 minutos');
    await esperar(20);
    assert.equal(apks().length, 1);
    await nx.sesiones.reiniciar(id, 'prueba');
    sockets.get(id)!.user = s.user;
    sockets.get(id)!.abrir();
    await esperar(30);
    assert.equal(apks().length, 2);
});

test('un APK dañado no tumba el bot: queda anotado y se envía el enlace web', async t => {
    const { nx, principal, vincular, ping, apks } = await montar(t, '0'.repeat(64));
    principal.abrir();
    const { s } = await vincular();
    assert.equal(apks().length, 0);
    assert.match(String(s.enviados.at(-1)!.contenido.text), /asunabot\.com\/cliente/);
    assert.equal(await ping(s), 0);
    assert.ok(nx.db.db.prepare("SELECT 1 FROM incidentes WHERE tipo='cliente.apk'").get());
});

test('borrar un sub-bot elimina también las credenciales de vínculos anteriores', async t => {
    const { nx } = await montar(t);
    for (const id of ['sb-uno', 'sb-dos']) {
        nx.db.crearSesion({ id, tipo: 'subbot', numero: id === 'sb-uno' ? numero : '573000000022', dueno: 'titular' });
        fs.mkdirSync(path.join(nx.db.dirSesiones, id + '.db.revocada-abc'), { recursive: true });
        fs.writeFileSync(path.join(nx.db.dirSesiones, id + '.db.revocada-abc', 'auth.db'), 'x');
    }
    nx.sesiones.borrar('sb-uno', 'prueba');
    assert.deepEqual(fs.readdirSync(nx.db.dirSesiones).filter(f => f.startsWith('sb-')), ['sb-dos.db.revocada-abc']);
});

test('al desvincular desde WhatsApp se borra todo al instante, y se puede volver a vincular', async t => {
    const { nx, sockets, principal, vincular, apks } = await montar(t);
    principal.abrir();
    const { id, s } = await vincular();
    const dir = nx.db.dirSesiones;
    for (const f of ['.db', '.db-wal', '.db.bak']) fs.writeFileSync(path.join(dir, id + f), 'x');
    fs.mkdirSync(path.join(dir, id + '.db.revocada-abc'));
    fs.writeFileSync(path.join(dir, 'principal.db'), 'x');
    for (const a of ['cfgsesion', 'gruposbot', 'dispositivoCliente', 'reenvioCliente']) nx.db.guardarDato(a, id, {});
    nx.db.guardarDato('suboff', 'g@g.us', [id, 'sb-otro']);
    // Un corte normal no borra nada.
    s.cerrar(428);
    await esperar(20);
    assert.ok(nx.db.sesion(id));
    await nx.sesiones.reiniciar(id, 'prueba');
    const nuevo = sockets.get(id)!;
    nuevo.user = s.user;
    nuevo.abrir();
    nuevo.cerrar(401);
    await esperar(30);
    assert.equal(nx.db.sesion(id), undefined);
    assert.deepEqual(fs.readdirSync(dir).filter(f => f.startsWith(id)), []);
    assert.ok(fs.existsSync(path.join(dir, 'principal.db')), 'el principal no se toca');
    assert.equal((nx.db.db.prepare('SELECT count(*) n FROM datos WHERE clave = ?').get(id) as { n: number }).n, 0);
    assert.deepEqual(nx.db.dato('suboff', 'g@g.us', []), ['sb-otro']);
    const otra = await vincular();
    assert.notEqual(otra.id, id);
    assert.equal(apks().length, 2, 'es un vínculo nuevo: recibe el APK');
});

test('al encender se quitan los restos de sub-bots que ya no existen', async t => {
    const { nx } = await montar(t);
    const dir = nx.db.dirSesiones, vivo = 'sb-aaaaaaaaaaaa', ido = 'sb-bbbbbbbbbbbb', cerrado = 'sb-cccccccccccc';
    nx.db.crearSesion({ id: vivo, tipo: 'subbot', numero: '573000000031', dueno: 'x' });
    nx.db.crearSesion({ id: cerrado, tipo: 'subbot', numero: '573000000032', dueno: 'x' });
    nx.db.actualizarSesion(cerrado, { estado: 'cerrada_sesion' });
    fs.mkdirSync(dir, { recursive: true });
    for (const f of [vivo + '.db', vivo + '.db-wal', vivo + '.db.bak', ido + '.db', ido + '.db-shm', cerrado + '.db', 'principal.db.bak']) fs.writeFileSync(path.join(dir, f), 'x');
    fs.mkdirSync(path.join(dir, vivo + '.db.revocada-abc'));
    nx.db.guardarDato('gruposbot', ido, []); nx.db.guardarDato('gruposbot', vivo, []); nx.db.guardarDato('cfgsesion', '*subbots', ['a']);
    nx.sesiones.limpiarRestos();
    assert.deepEqual(fs.readdirSync(dir).filter(f => /^(sb|principal\.db\.bak)/.test(f)).sort(), ['principal.db.bak', vivo + '.db', vivo + '.db-wal']);
    assert.equal(nx.db.sesion(cerrado), undefined);
    assert.deepEqual(nx.db.datosDe('gruposbot').map(d => d.clave), [vivo]);
    assert.deepEqual(nx.db.dato('cfgsesion', '*subbots', []), ['a']);
});

test('app nueva a sub-bots que ya funcionan: una vez a su propio chat, y los antiguos pueden crear cuenta', async t => {
    const { nx, sockets, principal, ping, apks } = await montar(t);
    for (const [id, num] of [['sb-previo', numero], ['sb-otro', '573000000031']] as const) {
        nx.db.crearSesion({ id, tipo: 'subbot', numero: num, dueno: 'titular' });
        nx.db.db.prepare('INSERT INTO subbots_previos VALUES (?)').run(id);
        nx.db.guardarDato('envioApp', id, {});
    }
    await nx.sesiones.reiniciar('sb-previo', 'prueba');
    const s = sockets.get('sb-previo')!; s.user = { id: numero + ':3@s.whatsapp.net' }; s.abrir(); await esperar(20);
    const auth = new Cuentas(nx.db, 'a'.repeat(32));
    let falla = true;
    const privado = async (num: string, m: Record<string, unknown>) => { if (falla) throw Error('red'); await s.sendMessage(num + '@s.whatsapp.net', m); };
    const titular = (id: string) => id === 'sb-previo' ? s.user!.id : undefined;
    await enviarApp(auth, APK, privado, titular);
    assert.deepEqual([apks().length, nx.db.dato<any>('envioApp', 'sb-previo', null).veces], [0, 1], 'falló: queda en la cola');
    falla = false; nx.db.guardarDato('envioApp', 'sb-previo', { veces: 1 });
    await enviarApp(auth, APK, privado, titular);
    await enviarApp(auth, APK, privado, titular);
    assert.equal(apks().length, 1, 'una sola vez');
    assert.equal(apks()[0]!.jid, jid);
    assert.deepEqual(nx.db.datosDe('envioApp').map(d => d.clave), ['sb-otro'], 'el desconectado espera');
    assert.equal(cuenta(nx.db, 'sb-previo')?.fase, 'activa');
    assert.ok(await ping(s) > 0, 'sigue respondiendo');
    let codigo = '';
    const r = await auth.iniciar(numero, '0001', true, async (_n, texto) => { codigo = texto.match(/\d{6}/)![0]; }) as { solicitud: string };
    assert.equal(auth.verificar(numero, r.solicitud, codigo)?.activa, true, 'crea su cuenta y entra');
    assert.equal(principal.enviados.length, 0);
});

test('olvidé mi PIN: código al propio chat, cierra lo anterior y desbloquea; sin el código no cambia nada', async t => {
    const { nx, vincular, sockets } = await montar(t);
    const { id } = await vincular();
    const auth = new Cuentas(nx.db, 'a'.repeat(32));
    let codigo = '', envios = 0;
    const enviar = async (_n: string, texto: string) => { codigo = texto.match(/\d{6}/)![0]; envios++; };
    const pedir = async (pin: string, olvido: boolean) => {
        const c = cuenta(nx.db, id)!; c.envios = []; nx.db.guardarDato('cliente', id, c);
        return (await auth.iniciar(numero, pin, true, enviar, olvido) as { solicitud: string }).solicitud;
    };
    await pedir('9999', true);
    assert.equal(envios, 0, 'sin cuenta creada no hay PIN que cambiar');
    const viejo = auth.verificar(numero, await pedir('0001', false), codigo)!.token;
    assert.ok(auth.autorizar(viejo));
    const tras = envios; await pedir('5555', false);
    assert.equal(envios, tras, 'registrarse otra vez no cambia el PIN');
    for (let i = 0; i < 5; i++) await auth.iniciar(numero, '7777', false, enviar);
    assert.equal(await auth.iniciar(numero, '0001', false, enviar), null, 'bloqueada por intentos');
    const sol = await pedir('2468', true);
    assert.equal(auth.verificar(numero, sol, '000000'), null);
    assert.ok(auth.autorizar(viejo), 'sin el código todo sigue igual');
    assert.ok(auth.verificar(numero, sol, codigo)?.token);
    assert.equal(auth.autorizar(viejo), undefined, 'se cierra lo abierto con el PIN anterior');
    assert.equal(await auth.iniciar(numero, '0001', false, enviar), null);
    assert.ok(await auth.iniciar(numero, '2468', false, enviar));
    assert.ok(sockets.size);
});
