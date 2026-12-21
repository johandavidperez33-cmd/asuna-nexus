import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { cliente } from '../src/cliente/api.ts';
import { cuenta } from '../src/cliente/cuentas.ts';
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
    const sockets = new Map<string, SocketFalso>();
    const nx = new Nexus(configPrueba(dir), async id => {
        const s = new SocketFalso(); sockets.set(id, s); return s;
    }, REGISTROS, crearLogger('silent'));
    const server = cliente(nx, 'a'.repeat(32)).listen(0, '127.0.0.1');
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
        s.ev.emit('messages.upsert', { type: 'notify', messages: [{
            key: { remoteJid: '573000000055@s.whatsapp.net', id: 'M' + Math.random(), fromMe: false },
            message: { conversation: '#ping' }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: 'Ana',
        }] });
        await esperar(60);
        return s.enviados.length;
    };
    const apks = () => principal.enviados.filter(e => e.contenido.document);
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    let token = '';
    const post = async (accion: string, datos = {}) => (await fetch(`http://127.0.0.1:${addr.port}/cliente/api`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ accion, ...datos }),
    })).json() as Promise<any>;
    const activar = async () => {
        const { solicitud } = await post('registro', { numero: '+' + numero, pin: '0001' });
        const codigo = String(principal.enviados.at(-1)!.contenido.text).match(/\d{6}/)![0];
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

test('si el bot principal está desconectado, el APK sale en cuanto vuelve', async t => {
    const { principal, vincular, apks } = await montar(t);
    await vincular();
    assert.equal(apks().length, 0);
    principal.abrir();
    await esperar(20);
    assert.equal(apks().length, 1);
});

test('un APK dañado no tumba el bot: queda anotado y se envía el enlace web', async t => {
    const { nx, principal, vincular, ping, apks } = await montar(t, '0'.repeat(64));
    principal.abrir();
    const { s } = await vincular();
    assert.equal(apks().length, 0);
    assert.match(String(principal.enviados.at(-1)!.contenido.text), /asunabot\.com\/cliente/);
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
