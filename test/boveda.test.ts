import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { usarAuthCifrado, leerLlaveMaestra, cifrar, descifrar, llaveSesion } from '../src/sessions/boveda.ts';
import { dirTemporal } from './falso.ts';

const maestra = crypto.randomBytes(32);

test('las credenciales quedan cifradas en el disco y se recuperan al reabrir', async () => {
    const ruta = path.join(dirTemporal(), 's1.db');
    const a = await usarAuthCifrado(ruta, 's1', maestra);
    const idPub = Buffer.from(a.state.creds.signedIdentityKey.public);
    await a.state.keys.set({ 'pre-key': { '1': { public: new Uint8Array([1, 2, 3]), private: new Uint8Array([9, 9, 9]) } } });
    await a.saveCreds();
    a.close();
    const crudo = fs.readFileSync(ruta);
    assert.equal(crudo.includes(Buffer.from('signedIdentityKey')), false, 'no se ve en texto plano');
    assert.equal(crudo.includes(idPub), false);
    const b = await usarAuthCifrado(ruta, 's1', maestra);
    assert.deepEqual(Buffer.from(b.state.creds.signedIdentityKey.public), idPub);
    const k = await b.state.keys.get('pre-key', ['1', '2']);
    assert.deepEqual(Buffer.from(k['1']!.private), Buffer.from([9, 9, 9]));
    assert.equal(k['2'], undefined);
    await b.state.keys.set({ 'pre-key': { '1': null } });
    assert.deepEqual(await b.state.keys.get('pre-key', ['1']), {});
    b.close();
});

test('con otra llave, o copiando el archivo a otra sesión, NO se puede leer', async () => {
    const dir = dirTemporal();
    const ruta = path.join(dir, 's1.db');
    const a = await usarAuthCifrado(ruta, 's1', maestra);
    await a.saveCreds();
    a.close();
    await assert.rejects(usarAuthCifrado(ruta, 's1', crypto.randomBytes(32)), 'otra llave');
    fs.copyFileSync(ruta, path.join(dir, 's2.db'));
    await assert.rejects(usarAuthCifrado(path.join(dir, 's2.db'), 's2', maestra), 'otra sesión');
});

test('cifrado autenticado: un byte cambiado se detecta', () => {
    const k = llaveSesion(maestra, 'x');
    const c = cifrar(k, 'hola', 'aad');
    assert.equal(descifrar(k, c, 'aad'), 'hola');
    c[c.length - 1]! ^= 1;
    assert.throws(() => descifrar(k, c, 'aad'));
    assert.equal(leerLlaveMaestra(undefined), null);
    assert.throws(() => leerLlaveMaestra('corta'));
});
