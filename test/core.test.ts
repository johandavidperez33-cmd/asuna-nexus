import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CacheLRU } from '../src/core/cache.ts';
import { Circuito, CubetaFichas, esperaConJitter } from '../src/core/backoff.ts';
import { ColaLlena, Planificador, TareaVencida } from '../src/core/scheduler.ts';
import { leerConfig, ErrorConfig } from '../src/config.ts';
import { esperar } from './falso.ts';

test('caché LRU: borra la menos usada y respeta el TTL', async () => {
    const c = new CacheLRU<string, number>({ max: 2, ttlMs: 30 });
    c.set('a', 1); c.set('b', 2);
    c.get('a');
    c.set('c', 3);
    assert.equal(c.get('b'), undefined, 'b era la menos usada');
    assert.equal(c.get('a'), 1);
    await esperar(40);
    assert.equal(c.get('a'), undefined, 'venció');
    for (let i = 0; i < 2; i++) c.set('k' + i, i);
    assert.equal(c.recortar(0.5), 1);
    assert.equal(c.size, 1);
});

test('espera con jitter nunca pasa del techo', () => {
    for (let i = 0; i < 50; i++) {
        const ms = esperaConJitter(i, { baseMs: 1000, maxMs: 60_000 });
        assert.ok(ms >= 0 && ms <= 60_000);
    }
    assert.equal(esperaConJitter(3, { baseMs: 1000, maxMs: 60_000, azar: () => 0.5 }), 4000);
});

test('circuit breaker: abre tras N fallos y se semiabre tras el enfriamiento', () => {
    let t = 0;
    const c = new Circuito({ umbralFallos: 3, enfriamientoMs: 100, ahora: () => t });
    c.fallo(); c.fallo();
    assert.equal(c.estado, 'cerrado');
    c.fallo();
    assert.equal(c.estado, 'abierto');
    assert.equal(c.permite(), false);
    t = 150;
    assert.equal(c.estado, 'semiabierto');
    c.fallo();
    assert.equal(c.estado, 'abierto', 'un fallo en semiabierto vuelve a abrir');
    t = 300; c.exito();
    assert.equal(c.estado, 'cerrado');
});

test('cubeta de fichas limita los arranques por segundo', () => {
    let t = 0;
    const b = new CubetaFichas(2, 2, () => t);
    assert.ok(b.tomar()); assert.ok(b.tomar());
    assert.equal(b.tomar(), false);
    assert.equal(b.esperaMs(), 500);
    t = 500;
    assert.ok(b.tomar());
});

test('planificador: prioridad, cola acotada, tiempo máximo y descarte', async () => {
    const p = new Planificador({ concurrencia: 1, limitesCola: [10, 10, 10, 10, 1] });
    const orden: string[] = [];
    let soltar!: () => void;
    const bloqueo = p.encolar({ prioridad: 2, nombre: 'bloqueo', timeoutMs: 1000, ejecutar: () => new Promise<void>((ok) => { soltar = ok; }) });
    const baja = p.encolar({ prioridad: 4, nombre: 'baja', timeoutMs: 1000, ejecutar: async () => { orden.push('baja'); } });
    await assert.rejects(p.encolar({ prioridad: 4, nombre: 'llena', timeoutMs: 1000, ejecutar: async () => {} }), ColaLlena);
    const alta = p.encolar({ prioridad: 1, nombre: 'alta', timeoutMs: 1000, ejecutar: async () => { orden.push('alta'); } });
    soltar();
    await Promise.all([bloqueo, baja, alta]);
    assert.deepEqual(orden, ['alta', 'baja']);

    await assert.rejects(p.encolar({ prioridad: 2, nombre: 'lenta', timeoutMs: 20, ejecutar: () => new Promise(() => {}) }), TareaVencida);
    p.admiteHasta = 2;
    await assert.rejects(p.encolar({ prioridad: 3, nombre: 'media', timeoutMs: 100, ejecutar: async () => {} }), ColaLlena);
    p.admiteHasta = 0;
    assert.equal(p.admiteHasta, 1, 'los mensajes (P1) siempre se admiten');
    const s = p.estadisticas();
    assert.equal(s.vencidas, 1);
    assert.equal(s.enCurso, 0);
});

test('configuración: falla con mensajes claros y acepta una válida', () => {
    assert.throws(() => leerConfig({}), (e: unknown) => e instanceof ErrorConfig && /NEXUS_OWNERS/.test(e.message) && /NEXUS_SECRETO_TOKENS/.test(e.message));
    const c = leerConfig({ NEXUS_OWNERS: '+57 300 000 0001', NEXUS_ADMIN_CLAVE_SHA256: 'a'.repeat(64), NEXUS_SECRETO_TOKENS: 's'.repeat(32), NEXUS_CONCURRENCIA: '20' });
    assert.deepEqual(c.owners, ['573000000001']);
    assert.equal(c.recursos.concurrencia, 20);
    assert.throws(() => leerConfig({ NEXUS_OWNERS: '573000000001', NEXUS_ADMIN_CLAVE_SHA256: 'a'.repeat(64), NEXUS_SECRETO_TOKENS: 's'.repeat(32), NEXUS_CONCURRENCIA: 'mucho' }), /NEXUS_CONCURRENCIA/);
});
