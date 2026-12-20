import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Almacen } from '../src/storage/db.ts';
import { dirTemporal } from './falso.ts';

test('migraciones, usuarios y monedas que nunca quedan negativas', () => {
    const db = new Almacen(dirTemporal());
    assert.equal(db.version, 1);
    db.tocarUsuario('1@s.whatsapp.net', 'Ana');
    db.tocarUsuario('1@s.whatsapp.net', '');
    const u = db.usuario('1@s.whatsapp.net')!;
    assert.equal(u.nombre, 'Ana');
    assert.equal(u.mensajes, 2);
    assert.equal(db.sumarMonedas(u.jid, 500), 500);
    assert.equal(db.sumarMonedas(u.jid, -800), null, 'no alcanza: no resta');
    assert.equal(db.usuario(u.jid)!.monedas, 500);
    assert.equal(db.sumarMonedas('nadie@s.whatsapp.net', 10), null);
    assert.throws(() => db.sumarMonedas(u.jid, 1.5), RangeError);
    db.cerrar();
});

test('la transacción se deshace entera si algo falla', () => {
    const db = new Almacen(dirTemporal());
    db.tocarUsuario('1@s.whatsapp.net', 'A');
    assert.throws(() => db.transaccion(() => { db.sumarMonedas('1@s.whatsapp.net', 100); throw new Error('falla'); }));
    assert.equal(db.usuario('1@s.whatsapp.net')!.monedas, 0);
    db.cerrar();
});

test('paginación por cursor recorre todo sin repetir y la búsqueda escapa comodines', () => {
    const db = new Almacen(dirTemporal());
    for (let i = 0; i < 125; i++) db.tocarUsuario(`57300${String(i).padStart(7, '0')}@s.whatsapp.net`, i === 7 ? 'Kirito_100%' : 'u' + i);
    const vistos = new Set<string>();
    let cursor: string | null = null;
    let paginas = 0;
    do {
        const p = db.listarUsuarios({ cursor, limite: 50 });
        for (const u of p.items) { assert.ok(!vistos.has(u.jid)); vistos.add(u.jid); }
        cursor = p.siguiente;
        paginas++;
    } while (cursor);
    assert.equal(vistos.size, 125);
    assert.equal(paginas, 3);
    assert.equal(db.listarUsuarios({ buscar: '100%' }).items.length, 1);
    assert.equal(db.listarUsuarios({ buscar: '%' }).items.length, 1, '% se busca literal');
    db.cerrar();
});

test('arriendos: una sesión tiene un solo dueño hasta que el arriendo vence', async () => {
    const dir = dirTemporal();
    const a = new Almacen(dir);
    const b = new Almacen(dir); // otro proceso/servidor con la misma base
    a.crearSesion({ id: 's1', tipo: 'subbot', numero: '573000000002', dueno: 'x' });
    assert.ok(a.tomarArriendo('s1', 'nodo-a', 30));
    assert.equal(b.tomarArriendo('s1', 'nodo-b', 30), false, 'nodo-b no puede abrirla');
    assert.ok(a.tomarArriendo('s1', 'nodo-a', 30), 'el dueño renueva');
    await new Promise((ok) => setTimeout(ok, 40));
    assert.ok(b.tomarArriendo('s1', 'nodo-b', 30), 'venció: nodo-b la toma');
    assert.equal(a.tomarArriendo('s1', 'nodo-a', 30), false);
    a.cerrar(); b.cerrar();
});

test('números de sesión únicos y copia de seguridad', async () => {
    const dir = dirTemporal();
    const db = new Almacen(dir);
    db.crearSesion({ id: 's1', tipo: 'subbot', numero: '573000000002', dueno: 'x' });
    assert.throws(() => db.crearSesion({ id: 's2', tipo: 'subbot', numero: '573000000002', dueno: 'y' }));
    await db.copiaSeguridad(dir + '/copia.db');
    const copia = new Almacen(dir + '/restaurada');
    copia.cerrar();
    db.cerrar();
});
