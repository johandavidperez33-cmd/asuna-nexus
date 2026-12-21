import { test } from 'node:test';
import assert from 'node:assert/strict';
import { telefonoSubbot, resolverTelefonoSubbot, recordarTelefonos } from '../../src/messages/telefono-subbot.ts';

const lid = '123456789012345@lid';
const numero = '573000000001';
const pn = numero + ':2@s.whatsapp.net';

test('privado usa el teléfono directo o alterno sin el dispositivo', () => {
    assert.equal(telefonoSubbot({ remoteJid: pn, remoteJidAlt: lid }), numero);
    assert.equal(telefonoSubbot({ remoteJid: lid, remoteJidAlt: pn }), numero);
    assert.equal(telefonoSubbot({ remoteJid: lid }), '');
    assert.equal(telefonoSubbot({ remoteJid: lid, remoteJidAlt: lid }), '');
});

test('grupo solo usa la identidad del participante', () => {
    const grupo = { remoteJid: '123@g.us', remoteJidAlt: pn, participant: lid };
    assert.equal(telefonoSubbot(grupo), '');
    assert.equal(telefonoSubbot({ ...grupo, participantAlt: pn }), numero);
    assert.equal(telefonoSubbot({ ...grupo, participant: pn }), numero);
    assert.equal(telefonoSubbot({ ...grupo, participant: '123@s.whatsapp.net' }), '');
});

test('busca el LID sin dispositivo en la sesión actual', async () => {
    const signalRepository = { lidMapping: { getPNForLID: async (id: string) => id === lid ? pn : null } };
    assert.equal(await resolverTelefonoSubbot({ remoteJid: lid.replace('@', ':3@') }, { signalRepository }), numero);
    assert.equal(await resolverTelefonoSubbot({ remoteJid: lid }, {}), '');
});

test('si falla el mapa usa solo al participante exacto del grupo', async () => {
    const key = { remoteJid: '123@g.us', participant: lid };
    const signalRepository = { lidMapping: { getPNForLID: async () => { throw Error(); } } };
    const groupMetadata = async () => ({ participants: [{ id: '999@lid', phoneNumber: '573000000002@s.whatsapp.net' }, { id: lid, phoneNumber: pn }] });
    assert.equal(await resolverTelefonoSubbot(key, { signalRepository, groupMetadata }), numero);
    assert.equal(await resolverTelefonoSubbot({ ...key, participant: '998@lid' }, { groupMetadata }), '');
    assert.equal(await resolverTelefonoSubbot(key, { groupMetadata: async () => { throw Error(); } }), '');
});

test('no confunde un nombre, un LID ni el chat con un teléfono', async () => {
    const signalRepository = { lidMapping: { getPNForLID: async () => lid } };
    assert.equal(await resolverTelefonoSubbot({ remoteJid: lid }, { signalRepository }), '');
    assert.equal(await resolverTelefonoSubbot({ remoteJid: 'usuario@lid' }, {}), '');
    assert.equal(await resolverTelefonoSubbot({ remoteJid: '123@g.us', remoteJidAlt: pn }, {}), '');
});

test('alta del grupo con teléfono oculto en el mensaje: solo valen datos de la misma conexión', async () => {
    const sock = {};
    const key = { remoteJid: '123@g.us', participant: lid };
    recordarTelefonos(sock, [{ id: lid, phoneNumber: pn }, { id: '999@lid', phoneNumber: '573000000002@s.whatsapp.net' }]);
    assert.equal(await resolverTelefonoSubbot(key, sock), numero);
    assert.equal(await resolverTelefonoSubbot(key, {}), '');
    const alterno = {};
    recordarTelefonos(alterno, [{ id: pn, lid }]);
    assert.equal(await resolverTelefonoSubbot(key, alterno), numero);
});

test('si WhatsApp comunica tarde el número, el mismo .code lo obtiene sin preguntar', async () => {
    const sock = {};
    recordarTelefonos(sock, []);
    const key = { remoteJid: '123@g.us', participant: lid };
    const respuesta = resolverTelefonoSubbot(key, sock);
    setTimeout(() => recordarTelefonos(sock, [{ lid, phoneNumber: pn }]), 40);
    assert.equal(await respuesta, numero);
});
