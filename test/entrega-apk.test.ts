import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { cliente } from '../src/cliente/api.ts';
import { Cuentas, confirmar, cuenta, revocar } from '../src/cliente/cuentas.ts';
import { cargarApk, entregarPendiente, MIME_APK } from '../src/cliente/entrega.ts';
import { Almacen } from '../src/storage/db.ts';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import { SocketFalso, configPrueba, dirTemporal } from './falso.ts';

const numero = '573000000012';
const jid = numero + '@s.whatsapp.net';
const id = 'sb-prueba';
const apk = Buffer.from('contenido de prueba');
const clave = 'a'.repeat(32);

function vincular(db: Almacen) {
    db.crearSesion({ id, tipo: 'subbot', numero, dueno: jid });
    db.guardarDato('cliente', id, { numero, dueno: jid, fase: 'vinculo' });
}

test('solo publica el APK habilitado, legible y con resumen verificado', async t => {
    const dir = dirTemporal();
    const archivo = dir + '/Asuna.apk';
    const env = { APK_CLIENTE: archivo, SHA256_CLIENTE: createHash('sha256').update(apk).digest('hex'), PILOTO_VALIDADO: 'si' };
    const alertas: string[] = [];
    const alerta = (m: string) => alertas.push(m);
    assert.equal(cargarApk(env, alerta), null);
    writeFileSync(archivo, apk);
    assert.equal(cargarApk({ ...env, PILOTO_VALIDADO: 'no' }, alerta), null);
    assert.equal(cargarApk({ ...env, SHA256_CLIENTE: '0'.repeat(64) }, alerta), null);
    assert.equal(alertas.length, 3);
    assert.deepEqual(cargarApk(env, alerta), apk);

    const nx = new Nexus(configPrueba(dir), async () => new SocketFalso(), [], crearLogger('silent'));
    t.after(async () => { await nx.apagar(); });
    for (const habilitado of [false, true]) {
        const server = cliente(nx, clave, habilitado ? env : {}).listen(0, '127.0.0.1');
        try {
            await once(server, 'listening');
            const addr = server.address();
            assert.ok(addr && typeof addr === 'object');
            const r = await fetch('http://127.0.0.1:' + addr.port + '/cliente/Asuna.apk');
            assert.equal(r.status, habilitado ? 200 : 503);
            if (habilitado) {
                assert.equal(r.headers.get('content-type'), MIME_APK);
                assert.deepEqual(Buffer.from(await r.arrayBuffer()), apk);
            } else assert.match(await r.text(), /https:\/\/asunabot.com\/cliente\//);
        } finally { server.close(); }
    }
});

test('primera conexión confirmada: privado al titular, aviso web una vez y APK al habilitarlo tras reinicio', async t => {
    const dir = dirTemporal();
    let db = new Almacen(dir);
    t.after(() => db.cerrar());
    vincular(db);
    const mensajes: Record<string, unknown>[] = [];
    const enviar = async (destino: string, cuerpo: Record<string, unknown>) => {
        assert.equal(destino, numero);
        mensajes.push(cuerpo);
    };
    const turno = (archivo: Buffer | null) => entregarPendiente(new Cuentas(db, clave), archivo, enviar);
    await turno(apk);
    confirmar(db, id, '573000000002@s.whatsapp.net');
    await turno(apk);
    assert.equal(mensajes.length, 0);
    confirmar(db, id, numero + ':5@s.whatsapp.net');
    await turno(null);
    await turno(null);
    assert.equal(mensajes.length, 1);
    assert.match(String(mensajes[0]?.text), /https:\/\/asunabot.com\/cliente\//);
    assert.equal(cuenta(db, id)?.entrega, undefined);
    db.cerrar();
    db = new Almacen(dir);
    await turno(apk);
    confirmar(db, id, jid);
    await turno(apk);
    assert.equal(mensajes.length, 2);
    assert.equal(mensajes[1]?.fileName, 'Asuna.apk');
    assert.equal(mensajes[1]?.document, apk);
    assert.equal(mensajes[1]?.mimetype, MIME_APK);
    assert.equal(cuenta(db, id)?.entrega?.lista, true);
});

test('fallo del documento: enlace de respaldo, espera y reintento sin duplicar ni reactivar cuentas revocadas', async t => {
    const db = new Almacen(dirTemporal());
    t.after(() => db.cerrar());
    vincular(db);
    confirmar(db, id, jid);
    const auth = new Cuentas(db, clave);
    const ahora = Date.now();
    t.mock.method(Date, 'now', () => ahora);
    await entregarPendiente(auth, apk, async () => { throw Error('fallo de red'); });
    assert.equal(cuenta(db, id)?.entrega?.veces, 1);
    const recibidos: Record<string, unknown>[] = [];
    const turno = () => entregarPendiente(auth, apk, async (_, m) => { recibidos.push(m); });
    await turno();
    await turno();
    assert.equal(recibidos.length, 1);
    assert.match(String(recibidos[0]?.text), /cliente\/Asuna.apk/);
    t.mock.method(Date, 'now', () => ahora + 600_000);
    await entregarPendiente(auth, apk, async (_, m) => { recibidos.push(m); revocar(db, id); });
    assert.equal(recibidos[1]?.document, apk);
    assert.equal(cuenta(db, id)?.fase, 'revocada');
    await turno();
    assert.equal(recibidos.length, 2);
});

test('el principal espera la conexión y envía el documento solo al WhatsApp privado del titular', async t => {
    const dir = dirTemporal();
    const nx = new Nexus(configPrueba(dir), async () => new SocketFalso(), [], crearLogger('silent'));
    const principal = new SocketFalso();
    let abierta = false;
    t.mock.method(nx.sesiones, 'conexion', (nombre: string) =>
        nombre === 'principal' && abierta ? { estado: 'abierta', socket: principal } : undefined);
    vincular(nx.db);
    const archivo = dir + '/Asuna.apk';
    writeFileSync(archivo, apk);
    t.mock.timers.enable({ apis: ['setInterval'] });
    const server = cliente(nx, clave, {
        APK_CLIENTE: archivo, SHA256_CLIENTE: createHash('sha256').update(apk).digest('hex'), PILOTO_VALIDADO: 'si',
    });
    t.after(async () => { server.close(); await nx.apagar(); });
    const turno = async () => {
        t.mock.timers.tick(30_000);
        await new Promise<void>(ok => setImmediate(ok));
    };
    confirmar(nx.db, id, jid);
    await turno();
    assert.equal(cuenta(nx.db, id)?.entrega, undefined);
    abierta = true;
    await turno();
    await turno();
    assert.equal(principal.enviados.length, 1);
    assert.equal(principal.enviados[0]?.jid, jid);
    assert.deepEqual(principal.enviados[0]?.contenido.document, apk);
    assert.equal(cuenta(nx.db, id)?.entrega?.lista, true);
});

test('#code en grupo: el APK va al privado únicamente al terminar de vincularse, sin esperar al reloj', async t => {
    const dir = dirTemporal();
    const principal = new SocketFalso();
    const sub = new SocketFalso();
    const nx = new Nexus(configPrueba(dir), async () => {
        setTimeout(() => sub.pedirQr(), 5);
        return sub;
    }, REGISTROS, crearLogger('silent'));
    const conexion = nx.sesiones.conexion.bind(nx.sesiones);
    t.mock.method(nx.sesiones, 'conexion', (nombre: string) =>
        nombre === 'principal' ? { estado: 'abierta', socket: principal } : conexion(nombre));
    const archivo = dir + '/Asuna.apk';
    writeFileSync(archivo, apk);
    const server = cliente(nx, clave, {
        APK_CLIENTE: archivo, SHA256_CLIENTE: createHash('sha256').update(apk).digest('hex'), PILOTO_VALIDADO: 'si',
    });
    t.after(async () => { server.close(); await nx.apagar(); });
    const grupo = '120363000000000001@g.us';
    nx.db.guardarGrupo(grupo, { ajustes: { code: true } });
    nx.mensajes.recibir('principal', principal, {
        key: { id: 'solicitud', remoteJid: grupo, participant: jid, fromMe: false },
        message: { conversation: '#code' }, messageTimestamp: Math.floor(Date.now() / 1000),
    });
    const codigo = () => principal.enviados.some(e => e.jid === grupo && e.contenido.text === 'ABCD1234');
    for (let i = 0; i < 100 && !codigo(); i++) await new Promise(ok => setTimeout(ok, 10));
    assert.ok(codigo());
    const documentos = () => principal.enviados.filter(e => e.contenido.document);
    assert.equal(documentos().length, 0);
    const sesion = nx.db.sesionPorNumero(numero)!;
    assert.equal(cuenta(nx.db, sesion.id)?.fase, 'vinculo');
    sub.user = { id: numero + ':2@s.whatsapp.net' };
    sub.abrir();
    await new Promise<void>(ok => setImmediate(ok));
    assert.equal(cuenta(nx.db, sesion.id)?.fase, 'pendiente');
    assert.equal(documentos().length, 1);
    assert.equal(documentos()[0]?.jid, jid);
    assert.deepEqual(documentos()[0]?.contenido.document, apk);
    assert.equal(documentos()[0]?.contenido.fileName, 'Asuna.apk');
    await new Promise<void>(ok => setImmediate(ok));
    assert.equal(cuenta(nx.db, sesion.id)?.entrega?.lista, true);
    sub.abrir();
    await new Promise<void>(ok => setImmediate(ok));
    assert.equal(documentos().length, 1);
});

test('.code solo con LID verificado recupera el enlace en privado si la sesión ya está vinculada', async t => {
    const nx = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), REGISTROS, crearLogger('silent'));
    t.after(async () => nx.apagar());
    const principal = new SocketFalso();
    const grupo = '120363000000000001@g.us';
    nx.db.guardarGrupo(grupo, { ajustes: { code: true } });
    vincular(nx.db);
    confirmar(nx.db, id, jid);
    t.mock.method(nx.sesiones, 'crearSubbot', async () => {
        throw Object.assign(new Error('abierta'), { codigo: 'ya_vinculado' });
    });
    const lid = '123456789012345@lid';
    const { recordarTelefonos } = await import('../src/messages/telefono-subbot.ts');
    recordarTelefonos(principal, [{ id: lid, phoneNumber: jid }]);
    for (const mensaje of ['uno', 'dos']) {
        nx.mensajes.recibir('principal', principal, {
            key: { id: mensaje, remoteJid: grupo, participant: lid, fromMe: false },
            message: { conversation: '.code' }, messageTimestamp: Math.floor(Date.now() / 1000),
        });
        await new Promise(ok => setTimeout(ok, 80));
    }
    const enlaces = principal.enviados.filter(e => String(e.contenido.text).includes('/Asuna.apk'));
    assert.equal(enlaces.length, 1);
    assert.equal(enlaces[0]?.jid, jid);
    assert.ok(principal.enviados.every(e => !e.contenido.requestPhoneNumber));
});
