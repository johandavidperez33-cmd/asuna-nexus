// Fallos encontrados en la revisión de estabilidad: cada prueba reproduce uno.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import { PuertaAdmin } from '../src/admin/gateway.ts';
import { sha256 } from '../src/admin/auth.ts';
import { hacerCopia, hayEspacioParaCopia, listarCopias } from '../src/storage/copias.ts';
import { ColaLlena, Planificador } from '../src/core/scheduler.ts';
import { traer } from '../src/plugins/lib/comun.ts';
import { MotorMedia } from '../src/media/engine.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

const log = crearLogger('silent');

test('error grave: el bot sale con código de fallo para que systemd lo vuelva a encender; SIGTERM sale con 0', { timeout: 40_000 }, async () => {
    const correr = async (extra: string, alListo: (h: ReturnType<typeof spawn>) => void) => {
        const hijo = spawn(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(extra), 'src/main.ts'], {
            cwd: path.join(import.meta.dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'],
            env: { PATH: process.env.PATH, HOME: process.env.HOME, NEXUS_PERMITIR_ROOT: '1', NEXUS_DATOS: dirTemporal(),
                NEXUS_ROL: 'trabajador', NEXUS_NODO_ID: 'prueba', NEXUS_OWNERS: '573000000001', NEXUS_ADMIN_CLAVE_SHA256: sha256('x'), NEXUS_SECRETO_TOKENS: 'x'.repeat(40) },
        });
        let salida = '', listo = false;
        const leer = (c: Buffer) => { salida += c; if (!listo && salida.includes('Asuna Nexus encendido')) { listo = true; alListo(hijo); } };
        hijo.stdout.on('data', leer); hijo.stderr.on('data', leer);
        const codigo = await new Promise((ok) => hijo.on('exit', ok));
        assert.ok(listo, 'no llegó a encender: ' + salida.slice(-600));
        return codigo;
    };
    const [grave, orden] = await Promise.all([
        correr("setInterval(() => {}, 1000); process.on('SIGUSR2', () => { throw new Error('grave de prueba'); })", (h) => setTimeout(() => h.kill('SIGUSR2'), 300)),
        correr('setInterval(() => {}, 1000)', (h) => setTimeout(() => h.kill('SIGTERM'), 300)),
    ]);
    assert.notEqual(grave, 0);
    assert.equal(orden, 0);
});

test('canal en vivo: un teléfono que no lee se desconecta sin tumbar el bot', async (t) => {
    const cfg = configPrueba(dirTemporal());
    cfg.admin.claveHash = sha256('clave-de-prueba-123');
    const nx = new Nexus(cfg, async () => new SocketFalso(), REGISTROS, log);
    let emitir: (evento: string, datos: unknown) => void = () => {};
    let suscritos = 0;
    nx.suscribir = ((fn: typeof emitir) => { emitir = fn; suscritos++; return () => { suscritos--; }; }) as typeof nx.suscribir;
    const puerta = new PuertaAdmin(nx, cfg.admin, log);
    const puerto = await puerta.escuchar();
    t.after(async () => { await puerta.cerrar(); await nx.apagar(); });
    const { token } = await (await fetch(`http://127.0.0.1:${puerto}/v1/sesion`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave: 'clave-de-prueba-123' }) })).json() as { token: string };
    const errores: Error[] = [];
    const anotar = (e: Error) => { errores.push(e); };
    process.on('uncaughtException', anotar);
    t.after(() => { process.off('uncaughtException', anotar); });
    const req = http.get({ port: puerto, path: '/v1/eventos', headers: { Authorization: 'Bearer ' + token } });
    req.on('error', () => {});
    await new Promise<void>((ok) => req.on('response', (r) => { r.pause(); r.on('error', () => {}); ok(); }));
    for (let i = 0; i < 400; i++) { emitir('resumen', { x: 'a'.repeat(50_000) }); if (i % 50 === 0) await esperar(1); }
    await esperar(100);
    assert.deepEqual(errores.map((e) => e.message), []);
    assert.equal(suscritos, 0, 'se dio de baja');
    req.destroy();
});

test('#web y descargas: no se puede apuntar a los servicios internos del servidor, ni con una redirección', async (t) => {
    let visitas = 0;
    const srv = http.createServer((_q, r) => { visitas++; r.end('secreto'); }).listen(0, '127.0.0.1');
    await new Promise((ok) => srv.once('listening', ok));
    t.after(() => { srv.close(); });
    const p = (srv.address() as { port: number }).port;
    const s = AbortSignal.timeout(5_000);
    for (const u of [`http://127.0.0.1:${p}/`, `http://localhost:${p}/`, `http://2130706433:${p}/`, `http://[::1]:${p}/`, `http://[::ffff:127.0.0.1]:${p}/`, `http://0.0.0.0:${p}/`, 'http://10.0.0.1/', 'http://169.254.169.254/', 'file:///etc/passwd']) {
        await assert.rejects(traer(u, s), /no permitida/, u);
    }
    const real = globalThis.fetch;
    t.after(() => { globalThis.fetch = real; });
    globalThis.fetch = (async (u: string | URL) => String(u).startsWith('https://1.1.1.1')
        ? new Response(null, { status: 302, headers: { location: `http://127.0.0.1:${p}/` } }) : real(u)) as typeof fetch;
    await assert.rejects(traer('https://1.1.1.1/x', s), /no permitida/);
    assert.equal(visitas, 0);
    globalThis.fetch = (async (u: string | URL) => String(u).endsWith('/a')
        ? new Response(null, { status: 302, headers: { location: '/b' } }) : new Response('bien')) as typeof fetch;
    assert.equal(String(await traer('https://1.1.1.1/a', s)), 'bien', 'una redirección normal sí se sigue');
    await assert.rejects(new MotorMedia({ ytdlp: '/bin/false' }).descargarLink('https://127.0.0.1/x'), /no permitida/);
});

test('copias: una sesión sin cambios conserva siempre una copia aunque se borren las carpetas viejas', async () => {
    const dir = dirTemporal();
    const nx = new Nexus(configPrueba(dir), async () => new SocketFalso(), REGISTROS, log);
    await nx.apagar();
    fs.mkdirSync(path.join(dir, 'sesiones'), { recursive: true });
    fs.copyFileSync(path.join(dir, 'nexus.db'), path.join(dir, 'sesiones', 's1.db'));
    // Las primeras copias envejecen 15 días (se renombran para no chocar con la nueva, que puede caer en el mismo segundo).
    // Antes de cada una la sesión "cambia" con una fecha fija por delante del reloj: así no depende de en qué milisegundo se cree su diario (-wal).
    const hace15 = new Date(Date.now() - 15 * 86_400_000);
    const viejas: string[] = [];
    for (const [i, n] of ['20200101-000000', '20200102-000000'].entries()) {
        const cambio = new Date(Date.now() + (i + 1) * 60_000);
        fs.utimesSync(path.join(dir, 'sesiones', 's1.db'), cambio, cambio);
        const a = await hacerCopia(dir);
        assert.equal(a.sesiones, 1);
        const vieja = path.join(dir, 'copias', n);
        fs.renameSync(a.carpeta, vieja);
        viejas.push(vieja);
    }
    const c = await hacerCopia(dir);
    assert.deepEqual([c.sesiones, c.omitidas], [0, 1], 'sin cambios y con copia vigente: se salta');
    fs.rmSync(c.carpeta, { recursive: true });
    for (const v of viejas) fs.utimesSync(v, hace15, hace15);
    const b = await hacerCopia(dir);
    assert.ok(viejas.every((v) => !fs.existsSync(v)), 'las viejas se borran');
    assert.ok(fs.existsSync(path.join(b.carpeta, 'sesiones', 's1.db')), 'se volvió a copiar');
});

test('contadores: si la base falla un momento, los mensajes contados no se pierden', async (t) => {
    const nx = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), REGISTROS, log);
    nx.db.crearSesion({ id: 'principal', tipo: 'principal', numero: '', dueno: 'owner' });
    t.after(() => nx.apagar());
    { nx.mensajes.alContar!('principal'); nx.mensajes.alActividad!('g@g.us', 'a@s.whatsapp.net'); }
    const real = nx.db.transaccion;
    nx.db.transaccion = () => { throw new Error('database is locked'); };
    nx.volcarContadores();
    nx.db.transaccion = real;
    { nx.mensajes.alContar!('principal'); nx.mensajes.alActividad!('g@g.us', 'a@s.whatsapp.net'); }
    nx.volcarContadores();
    assert.equal(nx.db.sesion('principal')!.mensajes, 2);
    assert.equal(nx.db.actividad('g@g.us', 'mensajes')[0]!.mensajes, 2);
});

test('temporales: al encender se borran los restos viejos de descargas, no los recientes ni otros archivos', async () => {
    const dir = dirTemporal();
    const viejo = new Date(Date.now() - 2 * 3_600_000);
    for (const n of ['nexus-yt-viejo', 'nexus-media-viejo', 'nexus-yt-nuevo', 'sesiones']) {
        fs.mkdirSync(path.join(dir, n));
        if (n !== 'nexus-yt-nuevo') fs.utimesSync(path.join(dir, n), viejo, viejo);
    }
    assert.equal(await new MotorMedia({ dirTemporal: dir }).limpiarTemporales(), 2);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['nexus-yt-nuevo', 'sesiones']);
});

test('grupos: una sola consulta a WhatsApp para varios mensajes, y un cambio a mitad de consulta no deja datos viejos', async () => {
    const { crearCaches, lectorGrupos } = await import('../src/sessions/baileys.ts');
    let consultas = 0;
    const g = lectorGrupos(crearCaches().grupos, async (id) => { const n = ++consultas; await esperar(5); if (id === 'malo') throw new Error('403'); return { id, subject: 'v' + n } as never; });
    await Promise.all([g.leer('a'), g.leer('a'), g.leer('a')]);
    await g.leer('a');
    assert.equal(consultas, 1);
    g.olvidar('a');
    const lenta = g.leer('a'); g.olvidar('a'); await lenta;
    assert.equal((await g.leer('a')).subject, 'v3', 'no se guardó la respuesta vieja');
    await assert.rejects(g.leer('malo')); await assert.rejects(g.leer('malo'));
    assert.equal(consultas, 5, 'un fallo no se guarda');
});

test('cola justa: un sub-bot ruidoso no deja esperando ni sin lugar a los demás', async () => {
    const p = new Planificador({ concurrencia: 1, limitesCola: [10, 10, 100, 10, 10] });
    const orden: string[] = [];
    const pedir = (origen: string) => p.encolar({ prioridad: 2, nombre: 'x', timeoutMs: 1_000, origen, ejecutar: async () => { orden.push(origen); } });
    const ruido = Array.from({ length: 80 }, () => pedir('ruidoso').catch((e) => e));
    const otros = ['a', 'b', 'c'].map(pedir);
    assert.equal(p.estadisticas().esperando[2], 53, '50 del ruidoso (la mitad) + 3');
    await Promise.all(otros);
    assert.ok(orden.length <= 6, `los otros salieron en ${orden.length} turnos`);
    const r = await Promise.all(ruido);
    assert.equal(r.filter((e) => e instanceof ColaLlena).length, 29, '1 corriendo + 50 en fila');
    assert.deepEqual(p.estadisticas().esperando, [0, 0, 0, 0, 0]);
});

test('copia diaria: se hace sola, no se repite antes de 24 h y dos a la vez son una', async (t) => {
    const dir = dirTemporal();
    const nx = new Nexus(configPrueba(dir), async () => new SocketFalso(), REGISTROS, log);
    t.after(() => nx.apagar());
    assert.equal(await nx.copiaDiaria(), true);
    assert.equal(await nx.copiaDiaria(), false);
    assert.equal(listarCopias(dir).length, 1);
    assert.ok(listarCopias(dir)[0]!.bytes > 0);
    fs.renameSync(path.join(dir, 'copias', listarCopias(dir)[0]!.nombre), path.join(dir, 'copias', '20200101-000000'));
    const [a, b] = await Promise.all([nx.crearCopia('x'), nx.crearCopia('y')]);
    assert.equal(a, b);
    assert.equal(await nx.copiaDiaria(Date.now() + 25 * 3_600_000), true, 'al otro día, otra');
    assert.equal(hayEspacioParaCopia(dir, 2 ** 27), false, 'con el disco casi lleno no se copia');
});
