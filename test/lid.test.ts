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
        assert.equal(nx.db.usuario('777666555@lid'), undefined);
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
