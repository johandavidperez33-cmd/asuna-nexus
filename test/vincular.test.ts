import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Turnos, turnos } from '../src/cliente/vincular.ts';
import { leerNumero } from '../src/plugins/builtin/subbot.ts';
import { cliente } from '../src/cliente/api.ts';
import { crearLogger } from '../src/core/logger.ts';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

test('turnos: clave de un solo uso, vencimiento, reintentos con límite y motivos claros', async () => {
    let ahora = 1_000, n = 0, abierta = false, falla = '';
    const t = new Turnos({ crearSubbot: async () => { if (falla) throw Object.assign(Error('x'), { codigo: falla }); return { codigo: 'ABCD000' + ++n, sesionId: 'sb-1' }; }, abierta: () => abierta }, () => ahora);
    const a = t.crear()!;
    assert.equal(t.estado(a.ticket)!.fase, 'esperando');
    assert.equal(t.estado('f'.repeat(32)), null);
    assert.equal(await t.otro(a.ticket), false, 'sin confirmar el número no hay código');
    assert.equal(await t.confirmar('000000', '573', 'x'), false);
    assert.equal(await t.confirmar(a.clave, '573000000021', 'd'), true);
    assert.equal(await t.confirmar(a.clave, '573000000022', 'otro'), false, 'la clave ya se usó');
    assert.deepEqual([t.estado(a.ticket)!.codigo, t.estado(a.ticket)!.segundos], ['ABCD0001', 60]);
    assert.equal(await t.otro(a.ticket), false, 'el código sigue vigente');
    ahora += 61_000; assert.equal(t.estado(a.ticket)!.otro, true); assert.ok(await t.otro(a.ticket));
    ahora += 61_000; assert.ok(await t.otro(a.ticket));
    ahora += 61_000; assert.equal(await t.otro(a.ticket), false, 'máximo 3');
    abierta = true;
    assert.deepEqual([t.estado(a.ticket)!.fase, t.estado(a.ticket)!.codigo], ['vinculado', undefined]);
    falla = 'ya_vinculado';
    const b = t.crear()!; await t.confirmar(b.clave, '573000000021', 'd');
    assert.match(t.estado(b.ticket)!.motivo!, /ya está vinculado/);
    const c = t.crear()!; ahora += 11 * 60_000;
    assert.equal(t.estado(c.ticket), null); assert.equal(await t.confirmar(c.clave, '573000000021', 'd'), false);
});

test('página: el mensaje desde WhatsApp confirma el número, la página muestra el código y avisa al quedar vinculado', async (t) => {
    const sockets = new Map<string, SocketFalso>();
    const nx = new Nexus(configPrueba(dirTemporal()), async (id) => { const s = new SocketFalso(); sockets.set(id, s); return s; }, REGISTROS, crearLogger('silent'));
    const server = cliente(nx, 'a'.repeat(32)).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => { server.close(); await nx.apagar(); });
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/cliente/vincular`;
    const post = async (accion: string, ticket?: string) => { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion, ticket }) }); return { estado: r.status, d: await r.json() as any }; };
    assert.equal((await post('crear')).estado, 503, 'sin bot oficial conectado');
    nx.db.crearSesion({ id: 'principal', tipo: 'principal', numero: '573000000099', dueno: 'owner' });
    await nx.sesiones.reiniciar('principal', 'prueba');
    const p = sockets.get('principal')!;
    p.user = { id: '573000000099:2@s.whatsapp.net' }; p.abrir();
    nx.ajustes.cambiar({ 'subbots.soloGrupos': true });
    const { d } = await post('crear');
    assert.match(d.enlace, /^https:\/\/wa\.me\/573000000099\?text=%23vincular%20\d{6}$/);
    const mandar = async (texto: string, chat = '573000000021@s.whatsapp.net', participant?: string) => {
        const antes = p.enviados.length;
        nx.mensajes.recibir('principal', p, { key: { id: 'V' + Math.random(), remoteJid: chat, participant, fromMe: false }, pushName: 'Ana', message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) });
        await esperar(80);
        return p.enviados.slice(antes).map((e) => String(e.contenido.text ?? '')).join('\n');
    };
    assert.match(await mandar(d.texto, '1@g.us', '573000000022@s.whatsapp.net'), /privado/);
    assert.equal((await post('estado', d.ticket)).d.fase, 'esperando');
    const r = mandar(d.texto);
    for (let i = 0; i < 40 && !nx.db.sesionPorNumero('573000000021'); i++) await esperar(10);
    const id = nx.db.sesionPorNumero('573000000021')!.id;
    for (let i = 0; i < 40 && !sockets.get(id); i++) await esperar(10);
    await esperar(20); sockets.get(id)!.pedirQr(); await r; await esperar(80);
    const e = (await post('estado', d.ticket)).d;
    assert.deepEqual([e.fase, e.codigo], ['codigo', 'ABCD1234']);
    assert.ok(!p.enviados.some((x) => JSON.stringify(x.contenido).includes('ABCD1234')), 'el código solo sale en la página');
    const s = sockets.get(id)!; s.user = { id: '573000000021:3@s.whatsapp.net' }; s.abrir(); await esperar(30);
    assert.equal((await post('estado', d.ticket)).d.fase, 'vinculado');
    assert.equal(nx.db.dato<any>('cliente', id, null).fase, 'pendiente', 'igual debe activarlo');
    assert.equal((await post('estado', 'x')).estado, 400);
    for (let i = 0; i < 10; i++) await post('crear');
    assert.equal((await post('crear')).estado, 429);
    nx.ajustes.cambiar({ 'subbots.pagina': false });
    assert.equal((await post('crear')).estado, 403);
});

test('número escrito en la página: da el código sin mandarle mensajes a nadie; lo que no se completa se borra', async (t) => {
    const sockets = new Map<string, SocketFalso>();
    const nx = new Nexus(configPrueba(dirTemporal()), async (id) => { const s = new SocketFalso(); sockets.set(id, s); if (id !== 'principal') setTimeout(() => s.pedirQr(), 5); return s; }, REGISTROS, crearLogger('silent'));
    const server = cliente(nx, 'a'.repeat(32), 0).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => { server.close(); await nx.apagar(); });
    const post = async (accion: string, x = {}) => { const r = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/cliente/vincular`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion, ...x }) }); return { estado: r.status, d: await r.json() as any }; };
    nx.db.crearSesion({ id: 'principal', tipo: 'principal', numero: '573000000099', dueno: 'owner' });
    await nx.sesiones.reiniciar('principal', 'prueba');
    const p = sockets.get('principal')!;
    p.user = { id: '573000000099:2@s.whatsapp.net' }; p.abrir();
    // WhatsApp devuelve el número como lo tiene registrado (México con el 1).
    Object.assign(p, { onWhatsApp: async (n: string) => (n === '+520000000000' ? [] : [{ exists: true, jid: n.slice(1).replace(/^52(?!1)/, '521') + '@s.whatsapp.net' }]) });
    assert.equal((await post('numero', { numero: '12' })).estado, 400);
    assert.match((await post('numero', { numero: '520000000000' })).d.error, /no tiene WhatsApp/);
    const { d } = await post('numero', { numero: '525500000001' });
    let e: any;
    for (let i = 0; i < 50 && (e = (await post('estado', { ticket: d.ticket })).d).fase !== 'codigo'; i++) await esperar(20);
    assert.equal(e.codigo, 'ABCD1234');
    const s = nx.db.sesionPorNumero('5215500000001')!;
    assert.equal(s.dueno, '5215500000001@s.whatsapp.net');
    assert.match((await post('numero', { numero: '525500000001' })).d.error, /Espera un minuto/);
    const sk = sockets.get(s.id)!; sk.user = { id: '5215500000001:4@s.whatsapp.net' }; sk.abrir(); await esperar(40);
    assert.equal((await post('estado', { ticket: d.ticket })).d.fase, 'vinculado');
    assert.equal(nx.db.dato<any>('cliente', s.id, null).fase, 'pendiente');
    assert.equal(p.enviados.length, 0, 'el bot oficial no le escribió a nadie');
    // Otro escribe un número que ya es bot (aunque esté caído): no puede tocarlo.
    sk.cerrar(428); await esperar(20);
    const ajeno = await post('numero', { numero: '525500000001' });
    assert.deepEqual([ajeno.estado, ajeno.d.confirmar], [409, true]);
});

test('turnos por número: límites y limpieza de lo que quedó a medias', async () => {
    let ahora = 1e9; const borrados: string[] = [];
    const t = new Turnos({ crearSubbot: async () => ({ codigo: 'ABCD0001', sesionId: 'x' }), abierta: () => false, descartar: (n) => { borrados.push(n); } }, () => ahora);
    for (let i = 0; i < 3; i++) { assert.ok('ticket' in t.directo('573000000021')); ahora += 61_000; }
    assert.match((t.directo('573000000021') as any).motivo, /una hora/);
    await esperar(5); ahora += 11 * 60_000; t.limpiar();
    assert.deepEqual(borrados, ['573000000021']);
    ahora += 3_600_000; assert.ok('ticket' in t.directo('573000000021'));
});

test('#code con el número oculto: lo pide y da el código en el mismo grupo', async (t) => {
    const sockets = new Map<string, SocketFalso>();
    const nx = new Nexus(configPrueba(dirTemporal()), async (id) => { const s = new SocketFalso(); sockets.set(id, s); if (id !== 'principal') setTimeout(() => s.pedirQr(), 5); return s; }, REGISTROS, crearLogger('silent'));
    const server = cliente(nx, 'a'.repeat(32), 0).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => { server.close(); await nx.apagar(); });
    nx.db.crearSesion({ id: 'principal', tipo: 'principal', numero: '573000000099', dueno: 'owner' });
    await nx.sesiones.reiniciar('principal', 'prueba');
    const s = sockets.get('principal')!; s.abrir();
    nx.db.tocarGrupo('9@g.us'); nx.db.guardarGrupo('9@g.us', { ajustes: { code: true } });
    const decir = async (texto: string, espera: RegExp, quien = '99988877766@lid') => {
        const antes = s.enviados.length, ver = () => JSON.stringify(s.enviados.slice(antes));
        nx.mensajes.recibir('principal', s, { key: { id: 'U' + Math.random(), remoteJid: '9@g.us', participant: quien, fromMe: false }, pushName: 'Cris', message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) });
        for (let i = 0; i < 80 && !espera.test(ver()); i++) await esperar(50);
        assert.match(ver(), espera); return s.enviados.slice(antes);
    };
    await decir('#code', /Cuál es tu número/);
    nx.mensajes.recibir('principal', s, { key: { id: 'X1', remoteJid: '9@g.us', participant: '55566677788@lid', fromMe: false }, message: { conversation: '3000000077' }, messageTimestamp: Math.floor(Date.now() / 1000) });
    await esperar(60);
    assert.equal(nx.db.sesionPorNumero('573000000077'), undefined, 'otra persona no contesta por ella');
    const r = await decir('300 000 0021', /ABCD1234/);
    assert.ok(r.filter((e) => e.contenido.text || e.contenido.interactive).every((e) => e.jid === '9@g.us'), 'todo en el mismo grupo');
    const ses = nx.db.sesionPorNumero('573000000021')!;
    assert.equal(ses.dueno, '573000000021@s.whatsapp.net');
    const sk = sockets.get(ses.id)!; sk.user = { id: '573000000021:4@s.whatsapp.net' }; sk.abrir(); await esperar(40);
    assert.equal(nx.db.dato<any>('cliente', ses.id, null).fase, 'pendiente');
    const { codigoPara } = { codigoPara: (n: string) => turnos()!.codigoPara(n) };
    assert.match(JSON.stringify(await codigoPara('573000000021')), /ya tuvo un bot/, 'no se puede tumbar el bot de otro');
});

test('número escrito en el chat: formatos que se aceptan', () => {
    for (const x of ['+57 300 123 4567', '573001234567', '300-123-4567', '0057 3001234567']) assert.equal(leerNumero(x), '573001234567', x);
    for (const x of ['4', 'hola 3001234567', '12345', '']) assert.equal(leerNumero(x), '', x);
});
