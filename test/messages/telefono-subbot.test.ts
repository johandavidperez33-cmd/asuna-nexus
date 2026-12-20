import { test } from 'node:test';
import assert from 'node:assert/strict';
import { telefonoSubbot } from '../../src/messages/telefono-subbot.ts';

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
