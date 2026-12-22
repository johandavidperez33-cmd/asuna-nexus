import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banco } from './banco.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import { esSpam, tieneLink, tipoDe } from '../src/messages/proteccion.ts';

const GRUPO = '120363000000000123@g.us', ADMIN = 'admin@s.whatsapp.net', NORMAL = 'normal@s.whatsapp.net', OWNER = '573000000001@s.whatsapp.net';
const DIA = 86_400_000;

test('protección: reconoce links de todo tipo sin confundir texto normal', () => {
    for (const t of ['https://x.co/a', 'mira www.algo.net', 'entra a pagina.com ya', 'chat.whatsapp.com/AbC123', 'wa.me/57300', 't.me/canal', 'HTTP://A.B/c', 'youtu.be/abc', 'pagina.com.']) assert.ok(tieneLink(t), t);
    for (const t of ['hola.como estas', 'son 3.500 pesos', 'mi correo es ana@gmail.com', 'ok...dale', 'a las 3.30', 'jaja.no', '@573000000001 hola', '24/7', 'y/o']) assert.ok(!tieneLink(t), t);
    assert.equal(tipoDe({ ephemeralMessage: { message: { viewOnceMessageV2: { message: { imageMessage: {} } } } } }), 'imagenes');
    assert.equal(tipoDe({ extendedTextMessage: { text: 'x', contextInfo: { quotedMessage: { imageMessage: {} } } } }), null, 'citar una foto no es mandarla');
    const r = { t: [], texto: '', veces: 0, desde: 0 };
    assert.deepEqual([0, 1, 2, 3].map((i) => esSpam(r, 'compra', 1000 + i)), [false, false, false, true]);
    const r2 = { t: [], texto: '', veces: 0, desde: 0 };
    assert.ok(![...Array(20).keys()].some((i) => esSpam(r2, 'm' + i, i * 3000)), 'charlar normal no es spam');
});

function montar() {
    const b = banco();
    let n = 0;
    const mandar = async (message: Record<string, unknown>, de = NORMAL, o: { id?: string; s?: SocketFalso; sesion?: string } = {}) => {
        const s = o.s ?? b.s, antes = s.enviados.length;
        b.nx.mensajes.recibir(o.sesion ?? 'principal', s, { key: { id: o.id ?? 'P' + ++n, remoteJid: GRUPO, participant: de, fromMe: false }, pushName: 'P', message, messageTimestamp: Math.floor(Date.now() / 1000) });
        await esperar(30);
        const l = s.enviados.slice(antes);
        return { borrado: l.some((e) => e.contenido.delete), texto: l.map((e) => String(e.contenido.text ?? '')).join('\n') };
    };
    const poner = (p: Record<string, boolean>) => { b.nx.db.tocarGrupo(GRUPO); assert.ok(b.nx.cambiarGrupo(GRUPO, { proteccion: p }, 'prueba')); };
    return { ...b, mandar, poner };
}

test('protección: borra lo prohibido y advierte; admins, Owner y lo permitido pasan', async () => {
    const { nx, mandar, poner } = montar();
    try {
        assert.equal((await mandar({ conversation: 'https://a.com' })).borrado, false, 'apagado por defecto');
        poner({ links: true, imagenes: true });
        const r = await mandar({ conversation: 'miren https://a.com' });
        assert.ok(r.borrado);
        assert.match(r.texto, /ADVERTENCIA[\s\S]*prohibidos los \*links\*/);
        assert.equal((await mandar({ conversation: 'https://a.com' }, ADMIN)).borrado, false);
        assert.equal((await mandar({ conversation: 'https://a.com' }, OWNER)).borrado, false);
        const otro = '573000000077@s.whatsapp.net';
        const f = await mandar({ imageMessage: { caption: 'hola' } }, otro);
        assert.ok(f.borrado); assert.match(f.texto, /prohibidas las \*imágenes\*/);
        assert.equal((await mandar({ videoMessage: {} }, otro)).borrado, false, 'los videos no están prohibidos');
        const rep = await mandar({ imageMessage: {} }, otro);
        assert.ok(rep.borrado); assert.equal(rep.texto, '', 'borra otra vez pero no repite el aviso');
        assert.equal((await mandar({ conversation: '#dl https://chat.whatsapp.com/AbCdEfGhIjKl' }, '573000000078@s.whatsapp.net')).borrado, true);
        assert.equal((await mandar({ conversation: '#web https://a.com' }, '573000000079@s.whatsapp.net')).borrado, false, 'los comandos que usan links funcionan');
        // Un admin con link en un comando: se atiende normal.
        assert.match((await mandar({ conversation: '#ping https://a.com' }, ADMIN)).texto, /./);
        nx.cambiarGrupo(GRUPO, { activo: false }, 'prueba');
        assert.equal((await mandar({ conversation: 'https://b.com' })).borrado, false, 'bot apagado en el grupo');
    } finally { await nx.apagar(); }
});

test('protección: spam, expulsión a la 3.ª solo si se activa, y sin avisos dobles entre bots', async () => {
    const { nx, s, mandar, poner } = montar();
    try {
        poner({ spam: true });
        const l = [];
        for (let i = 0; i < 4; i++) l.push((await mandar({ conversation: 'compra aquí' })).borrado);
        assert.deepEqual(l, [false, false, false, true]);
        assert.ok(!s.grupo.some((x) => x.startsWith('remove')));
        poner({ spam: false, links: true, expulsar: true });
        nx.db.guardarDato('advertencias', GRUPO, { '573000000088@s.whatsapp.net': 1 });
        const v = '573000000088@s.whatsapp.net', dos = new SocketFalso();
        const a = await mandar({ conversation: 'x.com/abc' }, v, { id: 'M1' });
        const b = await mandar({ conversation: 'x.com/abc' }, v, { id: 'M1', s: dos, sesion: 'sb-otro' });
        assert.match(a.texto, /2\/3/); assert.equal(b.borrado || !!b.texto, false, 'el otro bot no repite');
        nx.db.guardarDato('advertencias', GRUPO, { '573000000087@s.whatsapp.net': 2 });
        assert.match((await mandar({ conversation: 'x.com/abc' }, '573000000087@s.whatsapp.net')).texto, /fuera del grupo/);
        assert.ok(s.grupo.includes('remove:573000000087@s.whatsapp.net'));
    } finally { await nx.apagar(); }
});

test('protección: un bot que no es admin no hace nada y deja actuar al que sí; otro bot nuestro puede mandar fotos', async () => {
    const { nx, mandar, poner } = montar();
    try {
        poner({ imagenes: true });
        const sin = new SocketFalso(), con = new SocketFalso();
        sin.user = { id: '573000000060:1@s.whatsapp.net' }; con.user = { id: '573000000070:1@s.whatsapp.net' };
        const x = '573000000061@s.whatsapp.net';
        assert.equal((await mandar({ imageMessage: {} }, x, { id: 'Q1', s: sin, sesion: 'sb-a' })).borrado, false);
        assert.ok((await mandar({ imageMessage: {} }, x, { id: 'Q1', s: con, sesion: 'sb-b' })).borrado);
        assert.equal((await mandar({ imageMessage: {} }, '573000000060@s.whatsapp.net', { id: '3EB0AA', s: con, sesion: 'sb-b' })).borrado, false);
        assert.ok((await mandar({ imageMessage: {} }, '573000000060@s.whatsapp.net', { id: 'TEL1', s: con, sesion: 'sb-b' })).borrado, 'desde su teléfono sí cuenta');
    } finally { await nx.apagar(); }
});

test('sub-bots: a los 10 días sin activarse o sin conectarse se borran; con el servidor apagado no se cuenta', async () => {
    const { nx } = banco();
    const db = nx.db;
    try {
        if (!db.sesion('principal')) db.crearSesion({ id: 'principal', tipo: 'principal', numero: '', dueno: 'owner' });
        db.actualizarSesion('principal', { estado: 'abierta' });
        const crear = (id: string, i: number, estado: string, fase?: string) => {
            db.crearSesion({ id, tipo: 'subbot', numero: '57300000009' + i, dueno: NORMAL });
            db.actualizarSesion(id, { estado });
            if (fase) db.guardarDato('cliente', id, { numero: '57300000009' + i, dueno: NORMAL, fase });
        };
        crear('sb-activo', 1, 'abierta', 'activa'); crear('sb-viejo', 2, 'abierta'); crear('sb-sinactivar', 3, 'abierta', 'pendiente'); crear('sb-caido', 4, 'reconectando', 'activa');
        db.asegurarUsuario(NORMAL); db.sumarMonedas(NORMAL, 500);
        let t = Date.now();
        const pasar = async (dias: number) => { let n = 0; for (let i = 0; i < dias * 72; i++) { t += 20 * 60_000; n += await nx.borrarInactivos(t); } return n; };
        await nx.borrarInactivos(t);
        t += 30 * DIA; // servidor apagado un mes
        assert.equal(await nx.borrarInactivos(t), 0);
        assert.equal(await pasar(9), 0);
        db.actualizarSesion('principal', { estado: 'reconectando' });
        assert.equal(await pasar(3), 0, 'con el principal caído nadie puede activarse: no se cuenta');
        db.actualizarSesion('principal', { estado: 'abierta' });
        assert.equal(await pasar(2), 2);
        assert.deepEqual(['sb-activo', 'sb-viejo', 'sb-sinactivar', 'sb-caido'].map((i) => !!db.sesion(i)), [true, true, false, false]);
        assert.equal(db.usuario(NORMAL)!.monedas, 500, 'el dinero no se toca');
    } finally { await nx.apagar(); }
});

test('la lista de grupos de la app solo trae los del bot principal, sin borrar los demás', async () => {
    const { nx } = banco();
    const lista = () => (nx.listarGrupos({}) as { items: { jid: string }[] }).items.map((g) => g.jid);
    try {
        nx.db.tocarGrupo('1@g.us'); nx.db.tocarGrupo('2@g.us');
        assert.deepEqual(lista(), ['1@g.us', '2@g.us'], 'antes de traerlos de WhatsApp, todos');
        nx.db.guardarDato('gruposbot', 'sb-x', [{ jid: '2@g.us' }]);
        nx.db.guardarDato('gruposbot', 'principal', [{ jid: '1@g.us' }]);
        assert.deepEqual(lista(), ['1@g.us']);
        nx.db.guardarDato('gruposbot', 'principal', []);
        assert.deepEqual(lista(), []);
        assert.ok(nx.db.grupo('2@g.us'), 'los ajustes de los otros grupos no se borran');

    } finally { await nx.apagar(); }
});

test('si agregan o sacan al bot principal de un grupo, la lista de la app se actualiza sola', async () => {
    const s = new SocketFalso();
    const grupos: Record<string, unknown> = { a: { id: '1@g.us', subject: 'Uno', size: 3 }, b: { id: '2@g.us', subject: 'Dos', size: 3 } };
    Object.assign(s, { user: { id: '573000000099:4@s.whatsapp.net' }, groupFetchAllParticipating: async () => ({ ...grupos }) });
    const nx = new Nexus(configPrueba(dirTemporal()), async () => s, REGISTROS, crearLogger('silent'));
    const lista = () => (nx.listarGrupos({}) as { items: { jid: string }[] }).items.map((g) => g.jid);
    try {
        nx.iniciar();
        for (let i = 0; i < 40 && !s.ev.listenerCount('groups.upsert'); i++) await esperar(25);
        s.abrir();
        await nx.sincronizarGrupos('prueba');
        assert.deepEqual(lista(), ['1@g.us', '2@g.us']);
        delete grupos.b;
        s.ev.emit('group-participants.update', { id: '2@g.us', action: 'remove', participants: [{ id: '573000000099@s.whatsapp.net' }] });
        await esperar(3_500);
        assert.deepEqual(lista(), ['1@g.us']);
    } finally { await nx.apagar(); }
});

test('comandos bloqueados por grupo: el principal borra y advierte; Owner y admins pasan', async () => {
    const { nx, mandar } = montar();
    try {
        nx.db.tocarGrupo(GRUPO);
        assert.ok(nx.cambiarGrupo(GRUPO, { activo: true, comandosBloqueados: ['ping'] }, 'prueba'));
        // NORMAL (no admin): el comando no corre, se borra el mensaje y se advierte
        const r = await mandar({ conversation: '#ping' });
        assert.doesNotMatch(r.texto, /Pong/, 'el comando bloqueado no corre');
        assert.ok(r.borrado, 'borra el mensaje');
        assert.match(r.texto, /COMANDO BLOQUEADO[\s\S]*no se puede usar/);
        // Owner y admin del grupo sí pueden usarlo
        assert.match((await mandar({ conversation: '#ping' }, OWNER)).texto, /Pong/, 'el Owner puede');
        assert.match((await mandar({ conversation: '#ping' }, ADMIN)).texto, /Pong/, 'un admin puede');
        // Al desbloquear vuelve a funcionar para todos
        assert.ok(nx.cambiarGrupo(GRUPO, { comandosBloqueados: [] }, 'prueba'));
        assert.match((await mandar({ conversation: '#ping' })).texto, /Pong/, 'desbloqueado corre');
    } finally { await nx.apagar(); }
});
