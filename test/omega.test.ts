import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import { Latencias } from '../src/core/latencias.ts';
import { Almacen } from '../src/storage/db.ts';
import { hacerCopia, listarCopias } from '../src/storage/copias.ts';
import type { MensajeEntrante } from '../src/messages/engine.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

const log = crearLogger('silent');
const msg = (texto: string, id: string, chat = '120363000000000077@g.us'): MensajeEntrante => ({
    key: { id, remoteJid: chat, participant: '573000000009@s.whatsapp.net', fromMe: false },
    pushName: 'P', message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000),
});

test('latencias: percentiles correctos y el anillo no crece', () => {
    const l = new Latencias(100);
    assert.equal(l.percentiles().n, 0);
    for (let i = 1; i <= 250; i++) l.anotar(i);
    const p = l.percentiles();
    assert.equal(p.n, 100, 'solo guarda los últimos 100');
    assert.equal(p.max, 250);
    assert.ok(p.p50 >= 195 && p.p50 <= 205, `p50=${p.p50}`);
    assert.ok(p.p99 >= 248, `p99=${p.p99}`);
});

test('tras un "reinicio" el mismo comando no se repite (idempotencia en disco)', async () => {
    const dir = dirTemporal();
    const a = new Nexus(configPrueba(dir), async () => new SocketFalso(), REGISTROS, log);
    const s1 = new SocketFalso();
    a.mensajes.recibir('principal', s1, msg('#daily', 'REPETIDO-1'));
    await esperar(40);
    assert.equal(s1.enviados.length, 1);
    assert.ok(a.mensajes.estadisticas.latenciaMs.n >= 1, 'midió la latencia');
    await a.apagar();

    const b = new Nexus(configPrueba(dir), async () => new SocketFalso(), REGISTROS, log);
    const s2 = new SocketFalso();
    b.mensajes.recibir('principal', s2, msg('#daily', 'REPETIDO-1'));
    await esperar(40);
    assert.equal(s2.enviados.length, 0, 'WhatsApp lo reentregó pero no se volvió a pagar');
    assert.equal(b.mensajes.estadisticas.duplicados, 1);
    // Y el grupo quedó en la lista para la app.
    assert.equal(b.db.listarGrupos({}).items[0]?.jid, '120363000000000077@g.us');
    await b.apagar();
});

test('grupo apagado: el bot no responde ahí (salvo al Owner)', async () => {
    const nx = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), REGISTROS, log);
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('#ping', 'G1'));
    await esperar(30);
    const antes = s.enviados.length;
    assert.ok(antes >= 1);
    assert.ok(nx.cambiarGrupo('120363000000000077@g.us', { activo: false }, 'prueba'));
    nx.mensajes.recibir('principal', s, msg('#ping', 'G2'));
    await esperar(30);
    assert.equal(s.enviados.length, antes, 'nada nuevo en el grupo apagado');
    assert.equal(nx.cambiarGrupo('noexiste@g.us', { activo: false }, 'prueba'), false);
    await nx.apagar();
});

test('incidentes: se guardan, se listan del más nuevo al más viejo y se limpian', () => {
    const db = new Almacen(dirTemporal());
    db.incidente('aviso', 'presion', 'alta');
    db.incidente('grave', 'sesion.bloqueada', 'sb-1');
    const l = db.incidentes(10);
    assert.deepEqual(l.map((i) => i.tipo), ['sesion.bloqueada', 'presion']);
    assert.equal(db.limpiarIncidentes(-1), 2);
    db.cerrar();
});

test('copias: verificadas, incrementales y listables', async () => {
    const dir = dirTemporal();
    const db = new Almacen(dir);
    db.tocarUsuario('1@s.whatsapp.net', 'A');
    fs.mkdirSync(path.join(dir, 'sesiones'), { recursive: true });
    for (const n of ['sb-1', 'sb-2']) {
        const s = new DatabaseSync(path.join(dir, 'sesiones', n + '.db'));
        s.exec('CREATE TABLE t(x); INSERT INTO t VALUES(1)');
        s.close();
    }
    const r1 = await hacerCopia(dir);
    assert.equal(r1.sesiones, 2);
    const copia = new DatabaseSync(path.join(r1.carpeta, 'nexus.db'), { readOnly: true });
    assert.equal((copia.prepare('SELECT COUNT(*) n FROM usuarios').get() as { n: number }).n, 1);
    copia.close();

    await esperar(1100); // otra carpeta (el nombre lleva segundos)
    const s = new DatabaseSync(path.join(dir, 'sesiones', 'sb-2.db'));
    s.exec('INSERT INTO t VALUES(2)');
    s.close();
    const r2 = await hacerCopia(dir);
    assert.deepEqual([r2.sesiones, r2.omitidas], [1, 1], 'solo copia la que cambió');
    assert.equal(listarCopias(dir).length, 2);
    db.cerrar();
});

test('grupos: sincronizar trae nombres y miembros; +18 y #code por grupo', async () => {
    const { Nexus } = await import('../src/nexus.ts');
    const { REGISTROS } = await import('../src/plugins/index.ts');
    const { crearLogger } = await import('../src/core/logger.ts');
    const { SocketFalso, configPrueba, dirTemporal, esperar } = await import('./falso.ts');
    const nx = new Nexus(configPrueba(dirTemporal()), async () => {
        const s = new SocketFalso() as SocketFalso & { groupFetchAllParticipating: () => Promise<unknown> };
        s.groupFetchAllParticipating = async () => ({ '120363000000000999@g.us': { id: '120363000000000999@g.us', subject: 'Los Pros', size: 42 } });
        setTimeout(() => s.abrir(), 5);
        return s;
    }, REGISTROS, crearLogger('silent'));
    await nx.iniciar?.();
    for (let i = 0; i < 60 && !nx.sesiones.conexion('principal')?.socket; i++) await esperar(50);
    assert.ok(nx.sesiones.conexion('principal')?.socket, 'el bot falso se conectó');
    {
        assert.deepEqual(await nx.sincronizarGrupos('prueba'), { grupos: 1 });
        assert.ok(nx.cambiarGrupo('120363000000000999@g.us', { mas18: true, code: true }, 'prueba'));
        const g = (nx.listarGrupos({}) as { items: { nombre: string; miembros: number; mas18: boolean; code: boolean }[] }).items[0]!;
        assert.equal(g.nombre, 'Los Pros');
        assert.equal(g.miembros, 42);
        assert.ok(g.mas18 && g.code);
    }
    assert.deepEqual(nx.gruposDeBot('principal'), [{ jid: '120363000000000999@g.us', nombre: 'Los Pros', miembros: 42 }], 'los grupos quedan guardados por bot');
    assert.equal(nx.gruposDeBot('no-existe'), null);
    await nx.apagar();
});
