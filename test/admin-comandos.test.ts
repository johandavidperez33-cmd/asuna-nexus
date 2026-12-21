import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banco } from './banco.ts';

const ADMIN = 'admin@s.whatsapp.net', NORMAL = 'normal@s.whatsapp.net', OWNER = '573000000001@s.whatsapp.net';
const GRUPO = '120363000000000123@g.us';

test('admins: sacar, cerrar, link y advertencias; un no-admin no puede', async () => {
    const { nx, s, decir } = banco();
    try {
        assert.match(await decir('#kick @x', NORMAL, { menciones: ['573000000099@s.whatsapp.net'] }), /Solo los \*admins\*/);
        assert.match(await decir('#kick @x', ADMIN, { menciones: ['573000000099@s.whatsapp.net'] }), /Fuera/);
        assert.ok(s.grupo.includes('remove:573000000099@s.whatsapp.net'));
        assert.match(await decir('#cerrar', ADMIN), /cerrado/);
        assert.ok(s.grupo.includes('announcement'));
        assert.match(await decir('#link', ADMIN), /chat\.whatsapp\.com\/CodigoDePrueba123/);
        const v = '573000000098@s.whatsapp.net';
        assert.match(await decir('#warn @v', ADMIN, { menciones: [v] }), /1\/3/);
        assert.match(await decir('#warn @v', ADMIN, { menciones: [v] }), /2\/3/);
        assert.match(await decir('#warn @v', ADMIN, { menciones: [v] }), /fuera del grupo/);
        assert.ok(s.grupo.includes('remove:' + v));
    } finally { await nx.apagar(); }
});

test('admins: antilink borra links de otros grupos; #bot off apaga y un admin lo vuelve a prender', async () => {
    const { nx, s, decir } = banco();
    try {
        await decir('#antilink on', ADMIN);
        const antes = s.enviados.length;
        await decir('únanse https://chat.whatsapp.com/AbCdEfGhIjKlMn', NORMAL);
        assert.ok(s.enviados.slice(antes).some((e) => e.contenido.delete), 'borró el link');
        await decir('mi grupo https://chat.whatsapp.com/AbCdEfGhIjKlMn', ADMIN);
        assert.equal(s.enviados.slice(antes).filter((e) => e.contenido.delete).length, 1, 'el admin sí puede');

        assert.match(await decir('#bot off', ADMIN), /Ya no respondo/);
        assert.equal(await decir('#ping', NORMAL), '', 'apagado en el grupo');
        assert.match(await decir('#bot on', ADMIN), /Vuelvo a responder/);
        assert.equal(nx.db.grupo(GRUPO)!.activo, 1);
    } finally { await nx.apagar(); }
});

test('owner: dar dinero, bloquear y comandos de sub-bots; nadie más puede', async () => {
    const { nx, decir } = banco();
    try {
        const u = '573000000097@s.whatsapp.net';
        assert.match(await decir('#addmoney @u 5000', NORMAL, { menciones: [u] }), /Solo el \*Owner\*/);
        assert.match(await decir('#addmoney @u 5000', OWNER, { menciones: [u] }), /\$5\.000/);
        assert.match(await decir('#addmoney @u max', OWNER, { menciones: [u] }), /\$∞/);
        assert.match(await decir('#bloquear @u', OWNER, { menciones: [u] }), /ya no puede/);
        assert.equal(nx.db.usuario(u)!.activo, 0);
        assert.match(await decir('#subbots', OWNER), /No hay sub-bots/);
        assert.match(await decir('#modo grupos', OWNER), /Modo de este bot: \*grupos\*/);
        assert.match(await decir('#modo publico', OWNER), /publico/);
    } finally { await nx.apagar(); }
});

test('dueños de sub-bot: los comandos piden un sub-bot y un no-dueño no puede', async () => {
    const { nx, decir } = banco();
    try {
        assert.match(await decir('#apagarbot', NORMAL), /sub-bot/);
        assert.match(await decir('#mibot', NORMAL), /sub-bot/);
    } finally { await nx.apagar(); }
});
