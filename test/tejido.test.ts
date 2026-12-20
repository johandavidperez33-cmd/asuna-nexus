import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

const log = crearLogger('silent');

test('tras reiniciar, las sesiones arrancan escalonadas (sin tormenta de reconexión)', async () => {
    const dir = dirTemporal();
    const cfg = configPrueba(dir, {});
    cfg.recursos.arranquesPorSegundo = 20;
    const inicio: number[] = [];
    const nx = new Nexus(cfg, async () => { inicio.push(Date.now()); const s = new SocketFalso(); setTimeout(() => s.abrir(), 1); return s; }, REGISTROS, log);
    for (let i = 0; i < 40; i++) nx.db.crearSesion({ id: `sb-${i}`, tipo: 'subbot', numero: `5730000010${String(i).padStart(2, '0')}`, dueno: 'x' });
    nx.iniciar();
    await esperar(300);
    const primerSegundo = inicio.length;
    assert.ok(primerSegundo <= 30, `arrancaron ${primerSegundo} en 0,3 s (límite ~20/s + ráfaga)`);
    await esperar(2200);
    assert.equal(inicio.length, 41, 'al final arrancan todas (40 sub-bots + principal)');
    assert.equal(nx.sesiones.resumenEstados().abierta, 41);
    await nx.apagar();
});

test('dos servidores con la misma base: cada sesión la abre uno solo', async () => {
    const dir = dirTemporal();
    const abiertasPor: Record<string, number> = { a: 0, b: 0 };
    const crear = (nodo: string) => new Nexus({ ...configPrueba(dir), nodoId: nodo }, async () => { abiertasPor[nodo]!++; const s = new SocketFalso(); setTimeout(() => s.abrir(), 1); return s; }, REGISTROS, log);
    const a = crear('a');
    for (let i = 0; i < 10; i++) a.db.crearSesion({ id: `sb-${i}`, tipo: 'subbot', numero: `5730000020${i}0`, dueno: 'x' });
    const b = crear('b');
    a.iniciar(); b.iniciar();
    await esperar(200);
    assert.equal(abiertasPor.a! + abiertasPor.b!, 11, 'ninguna sesión se abrió dos veces');
    await a.apagar(); await b.apagar();
});
