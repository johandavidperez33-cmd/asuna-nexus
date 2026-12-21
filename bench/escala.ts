// Carga progresiva con sockets FALSOS (sin WhatsApp ni red): mide solo el núcleo de Nexus.
// Un proceso:        node --expose-gc bench/escala.ts uno 10000 30000 60000 120000
// Varios procesos:   node bench/escala.ts nodos 120000 4     (mata uno con SIGKILL y mide la recuperación)
import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { entregarPendiente } from '../src/cliente/entrega.ts';
import { Cuentas } from '../src/cliente/cuentas.ts';
import { crearLogger } from '../src/core/logger.ts';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { Almacen } from '../src/storage/db.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from '../test/falso.ts';

const RITMO = 1_000_000; // sin freno: aquí se busca el límite del núcleo (en producción manda NEXUS_ARRANQUES_POR_SEGUNDO)
const gc = (globalThis as { gc?: () => void }).gc ?? (() => {});
const ms = (t: number) => Math.round(performance.now() - t);
const heap = () => { gc(); gc(); return process.memoryUsage().heapUsed / 1048576; };
const cronometrar = (f: () => unknown) => { const t = performance.now(); f(); return Math.round((performance.now() - t) * 10) / 10; };

function sembrar(db: Almacen, n: number) {
    db.transaccion(() => {
        for (let i = 0; i < n; i++) {
            const numero = String(573100000000 + i);
            db.crearSesion({ id: 'sb-' + i, tipo: 'subbot', numero, dueno: 'lab' });
            db.guardarDato('cliente', 'sb-' + i, { numero, dueno: 'lab', fase: 'activa', sal: 'x', pin: 'y' });
        }
    });
}
function encender(dir: string, id: string, rol: 'completo' | 'trabajador', max: number) {
    const cfg = configPrueba(dir, { nodoId: id, rol });
    Object.assign(cfg.recursos, { arranquesPorSegundo: RITMO, reconexionesPorSegundo: RITMO, maxSesiones: max, presupuestoMB: 1e6 });
    const vivos = new Map<string, SocketFalso>();
    const nx = new Nexus(cfg, async (s) => { const k = new SocketFalso(); vivos.set(s, k); setImmediate(() => { k.user = { id: s.replace('sb-', '') + ':1@s.whatsapp.net' }; k.user.id = nx.db.sesion(s)!.numero + ':1@s.whatsapp.net'; k.abrir(); }); return k; }, REGISTROS, crearLogger('silent'));
    return { nx, vivos, abiertas: () => nx.sesiones.resumenEstados().abierta ?? 0 };
}
async function hasta(f: () => boolean, max: number) { const t = performance.now(); while (!f() && performance.now() - t < max) await esperar(50); return ms(t); }

async function trafico(vivos: Map<string, SocketFalso>, nx: Nexus, total: number) {
    const lista = [...vivos.values()], paso = Math.max(1, Math.floor(lista.length / total)), t = performance.now();
    if (!lista.length) return 0; // proceso de reserva: sin sesiones por ahora
    for (let i = 0; i < total; i++) {
        lista[(i * paso + i) % lista.length]!.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { id: 'L' + process.pid + '-' + t + '-' + i, remoteJid: `5731${String(i % 5000).padStart(8, '0')}@s.whatsapp.net`, fromMe: false },
            message: { conversation: i % 2 ? 'hola' : '#balance' }, messageTimestamp: Math.floor(Date.now() / 1000) }] });
        if (i % 500 === 0) await esperar(1);
    }
    while (nx.plan.estadisticas().enCurso > 0 || nx.plan.estadisticas().esperando.some((x) => x > 0)) await esperar(10);
    return ms(t);
}

async function uno(n: number) {
    const dir = dirTemporal(), { nx, vivos, abiertas } = encender(dir, 'solo', 'completo', 0);
    sembrar(nx.db, n);
    const h0 = heap(), r: Record<string, unknown> = { sesiones: n };
    const lag = monitorEventLoopDelay({ resolution: 10 });
    let t = performance.now();
    nx.iniciar();
    await hasta(() => abiertas() === n + 1, 90_000);
    r.abiertas = abiertas(); r.arranqueMs = ms(t);
    await esperar(400);
    r.heapPorSesionKB = Math.round((heap() - h0) * 10240 / n) / 10;
    const auth = new Cuentas(nx.db, 'a'.repeat(32));
    r.latidoMs = cronometrar(() => nx.sesiones.latir());
    r.repasoHuerfanasMs = cronometrar(() => nx.db.reclamarSesiones('solo', 60_000, 1000, { inicial: false, principal: true }));
    r.avisosPendientesMs = cronometrar(() => { void entregarPendiente(auth, null, async () => {}); });
    lag.enable();
    r.mensajes20000Ms = await trafico(vivos, nx, 20_000);
    lag.disable();
    r.pausaMaxTraficoMs = Math.round(lag.max / 1e6);
    r.latencia = nx.mensajes.estadisticas.latenciaMs; r.errores = nx.mensajes.estadisticas.errores;
    // Corte general: caen todas a la vez.
    t = performance.now();
    for (const s of [...vivos.values()]) s.cerrar(428);
    r.trasCorteAbiertas = abiertas();
    await hasta(() => abiertas() === n + 1, 60_000);
    r.recuperacionMs = ms(t); r.recuperadas = abiertas();
    await esperar(400);
    r.heapTrasCortePorSesionKB = Math.round((heap() - h0) * 10240 / n) / 10;
    r.oyentesPorSocket = [...vivos.values()].reduce((m, s) => Math.max(m, s.ev.listenerCount('messages.upsert') + s.ev.listenerCount('connection.update')), 0);
    r.rssMB = Math.round(process.memoryUsage().rss / 1048576);
    t = performance.now(); await nx.apagar(); r.apagadoMs = ms(t);
    console.log(JSON.stringify(r));
    fs.rmSync(dir, { recursive: true, force: true });
}

async function nodos(n: number, p: number) {
    const dir = dirTemporal(), db = new Almacen(dir);
    sembrar(db, n);
    const max = Math.ceil(n / (p - 1)) + 1, hijos: ChildProcess[] = [], est = new Map<number, { abiertas: number; rss: number; errores: number; pausa: number; trafico?: number }>();
    const abrir = (i: number) => { const h = fork(fileURLToPath(import.meta.url), ['hijo', dir, 'n' + i, i ? 'trabajador' : 'completo', String(max)], { execArgv: ['--disable-warning=ExperimentalWarning'] }); h.on('message', (m) => est.set(i, m as never)); hijos[i] = h; };
    const total = () => [...est.values()].reduce((a, x) => a + x.abiertas, 0);
    const t = performance.now();
    for (let i = 0; i < p; i++) abrir(i);
    await hasta(() => total() >= n + 1, 90_000);
    const r: Record<string, unknown> = { sesiones: n, procesos: p, arranqueMs: ms(t), porProceso: [...est.values()].map((x) => x.abiertas), rssMB: [...est.values()].map((x) => x.rss) };
    for (const h of hijos) h.send('trafico');
    await hasta(() => [...est.values()].every((x) => x.trafico !== undefined), 60_000);
    r.trafico10000PorProcesoMs = [...est.values()].map((x) => x.trafico); r.errores = [...est.values()].map((x) => x.errores); r.pausaMaxMs = [...est.values()].map((x) => x.pausa);
    // Caída brusca de un trabajador: sin apagado ordenado.
    const victima = [...est].filter(([i]) => i > 0).sort((a, b) => b[1].abiertas - a[1].abiertas)[0]![0];
    r.caidas = est.get(victima)!.abiertas;
    const c = performance.now();
    hijos[victima]!.kill('SIGKILL'); est.delete(victima);
    r.siguenAbiertas = total();
    await hasta(() => total() >= n + 1, 100_000);
    r.recuperacionMs = ms(c); r.abiertasFinal = total(); r.rssFinalMB = [...est.values()].map((x) => x.rss);
    r.duplicadas = (db.db.prepare('SELECT COUNT(*) n FROM (SELECT sesion FROM arriendos GROUP BY sesion HAVING COUNT(*) > 1)').get() as { n: number }).n;
    r.integridad = (db.db.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check;
    console.log(JSON.stringify(r));
    await Promise.all(hijos.map((h, i) => i === victima ? null : new Promise((ok) => { h.once('exit', ok); h.send('fin'); })));
    db.cerrar(); fs.rmSync(dir, { recursive: true, force: true });
}

async function hijo(dir: string, id: string, rol: 'completo' | 'trabajador', max: number) {
    const { nx, vivos, abiertas } = encender(dir, id, rol, max);
    const lag = monitorEventLoopDelay({ resolution: 10 });
    let trafMs: number | undefined;
    nx.iniciar();
    const reloj = setInterval(() => process.send!({ abiertas: abiertas(), rss: Math.round(process.memoryUsage().rss / 1048576), errores: nx.mensajes.estadisticas.errores, pausa: Math.round(lag.max / 1e6), trafico: trafMs }), 250);
    process.on('message', async (m) => {
        if (m === 'trafico') { lag.enable(); trafMs = await trafico(vivos, nx, 10_000); lag.disable(); }
        if (m === 'fin') { clearInterval(reloj); await nx.apagar(); process.exit(0); }
    });
    process.on('disconnect', () => process.exit(1));
}

const [modo, ...a] = process.argv.slice(2);
if (modo === 'hijo') await hijo(a[0]!, a[1]!, a[2] as 'completo', Number(a[3]));
else if (modo === 'nodos') { await nodos(Number(a[0] ?? 20_000), Number(a[1] ?? 3)); process.exit(0); }
else { for (const n of (modo === 'uno' ? a : ['1000', '10000']).map(Number)) await uno(n); process.exit(0); }
