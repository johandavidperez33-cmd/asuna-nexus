import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banco } from './banco.ts';
import { SocketFalso, esperar } from './falso.ts';

// WhatsApp puede esconder el número (LID). El bot debe reconocer a la misma persona igual.
test('LID: Owner y admins se reconocen con número oculto; un LID desconocido no es Owner', async () => {
    const { nx, decir } = banco();
    try {
        // Con el número que trae el propio mensaje
        assert.doesNotMatch(await decir('#subbots', '999888777@lid', { alt: '573000000001@s.whatsapp.net' }), /Solo el \*Owner\*/);
        // Sin ese dato: se averigua por los miembros del grupo
        assert.doesNotMatch(await decir('#subbots', '111222333@lid'), /Solo el \*Owner\*/);
        // Admin con LID
        assert.match(await decir('#cerrar', '444555666@lid'), /cerrado/);
        // Desconocido: sigue siendo un usuario normal
        assert.match(await decir('#subbots', '123123123@lid'), /Solo el \*Owner\*/);
    } finally { await nx.apagar(); }
});

test('LID: el saldo ganado con número oculto pasa a su número real', async () => {
    const { nx, decir } = banco();
    try {
        nx.db.tocarUsuario('777666555@lid', 'Leo');
        nx.db.sumarMonedas('777666555@lid', 500);
        await decir('#balance', '777666555@lid', { alt: '573000000071@s.whatsapp.net' });
        assert.deepEqual(nx.db.ocultos(), [], 'no queda ninguna cuenta con número oculto');
        assert.equal(nx.db.usuario('777666555@lid')?.jid, '573000000071@s.whatsapp.net', 'es la misma cuenta');
        assert.ok((nx.db.usuario('573000000071@s.whatsapp.net')?.monedas ?? 0) >= 500);
    } finally { await nx.apagar(); }
});

test('el dueño guardado con LID conserva el control de su sub-bot al reconocerse por su número', async () => {
    const { nx } = banco();
    try {
        const numero = '573000000072', sub = new SocketFalso();
        nx.db.crearSesion({ id: 'sb-lid', tipo: 'subbot', numero, dueno: '888999000@lid' });
        nx.db.guardarDato('cfgsesion', 'sb-lid', { modo: 'privado' });
        nx.mensajes.olvidarConfigSesion();
        const ping = async (lid: string, alt: string) => {
            nx.mensajes.recibir('sb-lid', sub, { key: { id: 'D' + Math.random(), remoteJid: lid, remoteJidAlt: alt, fromMe: false }, pushName: 'P',
                message: { conversation: '#ping' }, messageTimestamp: Math.floor(Date.now() / 1000) });
            await esperar(60);
            return sub.enviados.length;
        };
        assert.equal(await ping('121212121@lid', '573000000073@s.whatsapp.net'), 0, 'otra persona no');
        assert.ok(await ping('888999000@lid', numero + '@s.whatsapp.net') > 0, 'su dueño sí');
    } finally { await nx.apagar(); }
});

const crear = (db: { tocarUsuario(j: string, n: string): unknown }, ...l: string[]) => { for (const j of l) db.tocarUsuario(j, 'P'); };
const OCULTO = '100200300@lid', REAL = '573000000081@s.whatsapp.net', OTRO = '573000000082@s.whatsapp.net';

test('una sola cuenta: dinero, banco, inventario y colecciones se suman y no se pierde nada', async () => {
    const { nx } = banco();
    const db = nx.db;
    try {
        crear(db, OCULTO, REAL, '9100200300@lid');
        db.sumarMonedas(OCULTO, 700); db.sumarMonedas(REAL, 300); db.sumarMonedas('9100200300@lid', 5);
        db.guardarDato('u', OCULTO, { banco: 210_087, inv: { pan: 2, pico: 1 }, pokemon: [{ n: 'a' }], logros: ['x'], pareja: OTRO, clan: 'leones' });
        db.guardarDato('u', REAL, { banco: 13, inv: { pan: 3 }, pokemon: [{ n: 'b' }], logros: ['x', 'y'], pareja: '' });
        db.guardarDato('u', OTRO, { pareja: OCULTO });
        db.guardarDato('pareja', [OCULTO, OTRO].sort().join('|'), { banco: 40 });
        db.guardarDato('clan', 'leones', { lider: OCULTO, miembros: [OCULTO, OTRO], banco: 9 });
        db.guardarDato('advertencias', 'g@g.us', { [OCULTO]: 1, [REAL]: 1 });
        db.sumarActividad([{ grupo: 'g@g.us', jid: OCULTO, n: 4, ultimo: 1 }, { grupo: 'g@g.us', jid: REAL, n: 6, ultimo: 2 }] as never, 1);

        assert.equal(db.unirIdentidades([[OCULTO, REAL]]), 1);
        const revisar = () => {
            assert.equal(db.usuario(REAL)!.monedas, 1000);
            const u = db.dato<any>('u', REAL, null);
            assert.equal(u.banco, 210_100);
            assert.deepEqual(u.inv, { pan: 5, pico: 1 });
            assert.equal(u.pokemon.length, 2);
            assert.deepEqual([...u.logros].sort(), ['x', 'y']);
            assert.equal(u.pareja, OTRO); assert.equal(u.clan, 'leones');
        };
        revisar();
        assert.equal(db.dato<any>('u', OTRO, null).pareja, REAL);
        assert.equal(db.dato<any>('pareja', [REAL, OTRO].sort().join('|'), null).banco, 40);
        assert.deepEqual(db.dato<any>('clan', 'leones', null).miembros, [REAL, OTRO]);
        assert.equal(db.dato<any>('clan', 'leones', null).lider, REAL);
        assert.deepEqual(db.dato<any>('advertencias', 'g@g.us', null), { [REAL]: 2 });
        assert.equal((db.actividadDe('g@g.us', REAL) as { mensajes: number }).mensajes, 10);
        assert.deepEqual(db.ocultos(), ['9100200300@lid'], 'un LID parecido es otra persona');
        // Repetir no duplica, y pagar a cualquiera de los dos cae en la misma cuenta.
        assert.equal(db.unirIdentidades([[OCULTO, REAL]]), 0);
        revisar();
        db.sumarMonedas(OCULTO, 50); db.sumarMonedas('100200300:7@lid', 50);
        assert.equal(db.usuario(REAL)!.monedas, 1100);
        assert.equal(db.masRicos([OCULTO, REAL] as never).length, 1, 'el top no la repite');
    } finally { await nx.apagar(); }
});

test('una sola cuenta: el dinero infinito sigue infinito y el banco huérfano aparece', async () => {
    const { nx, decir } = banco();
    try {
        crear(nx.db, OCULTO, REAL);
        nx.db.fijarMonedas(OCULTO, Number.MAX_VALUE); nx.db.sumarMonedas(REAL, 100);
        nx.db.guardarDato('u', '55@lid', { banco: 210_087 });
        assert.deepEqual(nx.db.ocultos().sort(), [OCULTO, '55@lid'].sort());
        // La sesión ya conocía los números: se unen sin que nadie escriba.
        await nx.mensajes.unirOcultos({ signalRepository: { lidMapping: { getPNForLID: async (l: string) => l === OCULTO ? '573000000081:0@s.whatsapp.net' : null } } } as never,
            [{ participants: [{ id: '55@lid', phoneNumber: OTRO }] }]);
        assert.deepEqual(nx.db.ocultos(), []);
        assert.equal(nx.db.usuario(REAL)!.monedas, Number.MAX_VALUE);
        assert.match(await decir('#balance', OTRO), /210[.,]087/);
    } finally { await nx.apagar(); }
});

test('una sola cuenta: el mismo saldo en otro grupo, y otro sub-bot', async () => {
    const { nx, decir } = banco();
    try {
        crear(nx.db, OCULTO);
        nx.db.sumarMonedas(OCULTO, 777_123);
        const saldo = async (chat: string, de: string, alt?: string) => assert.match(await decir('#balance', de, { chat, alt }), /777[.,]123/);
        await saldo('1@g.us', OCULTO);
        await saldo('2@g.us', OCULTO, REAL);
        await saldo('3@g.us', REAL);
        await saldo('4@g.us', OCULTO);
        const sub = new SocketFalso();
        nx.mensajes.recibir('sb-x', sub, { key: { id: 'Z1', remoteJid: '5@g.us', participant: OCULTO, fromMe: false }, pushName: 'P',
            message: { conversation: '#balance' }, messageTimestamp: Math.floor(Date.now() / 1000) });
        await esperar(60);
        assert.match(sub.enviados.map((e) => String(e.contenido.text ?? e.contenido.caption ?? '')).join(), /777[.,]123/);
    } finally { await nx.apagar(); }
});

test('quien solo recibe dinero no sale como usuario hasta que usa el bot, y no pierde su premio', async () => {
    const { nx, decir } = banco();
    const lista = () => nx.db.listarUsuarios({}).items.map((u) => u.jid);
    try {
        nx.db.asegurarUsuario(OTRO); nx.db.sumarMonedas(OTRO, 100_000);
        assert.ok(!lista().includes(OTRO));
        assert.equal(nx.db.contarUsuarios(), 0);
        assert.equal(nx.db.masRicos([OTRO]).length, 0);
        assert.equal(nx.db.listarUsuarios({ buscar: '573000000082' }).items.length, 1, 'buscándolo sí aparece');
        assert.match(await decir('#balance', OTRO), /100[.,]000/);
        assert.ok(lista().includes(OTRO));
    } finally { await nx.apagar(); }
});
