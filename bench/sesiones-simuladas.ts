// LABORATORIO: mide cuánta RAM gasta el NÚCLEO de Nexus por sesión, con sockets FALSOS.
// Importante: esto NO incluye la memoria del socket real de Baileys (cifrado, WebSocket, llaves),
// que es la parte más grande. Sirve para comprobar que el núcleo no crece de más ni tiene fugas.
// Uso: npm run bench -- 1000 5000   (cantidades de sesiones a probar)

import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import type { MensajeEntrante } from '../src/messages/engine.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from '../test/falso.ts';

const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) { console.error('Corre con --expose-gc (npm run bench)'); process.exit(1); }
const MB = 1024 * 1024;
const medir = () => { gc(); gc(); const m = process.memoryUsage(); return { heap: m.heapUsed / MB, rss: m.rss / MB }; };

const cantidades = process.argv.slice(2).map(Number).filter((n) => n > 0);
const USUARIOS = Number(process.env.USUARIOS ?? 3000), MSJ = Number(process.env.MSJ ?? 20_000);
if (!cantidades.length) cantidades.push(100, 1000, 5000);

for (const n of cantidades) {
    const cfg = configPrueba(dirTemporal());
    cfg.recursos.arranquesPorSegundo = 1000;
    const sockets: SocketFalso[] = [];
    const nx = new Nexus(cfg, async () => { const s = new SocketFalso(); sockets.push(s); setImmediate(() => s.abrir()); return s; }, REGISTROS, crearLogger('silent'));
    nx.db.transaccion(() => { for (let i = 0; i < n; i++) nx.db.crearSesion({ id: `sb-${i}`, tipo: 'subbot', numero: String(573100000000 + i), dueno: 'lab' }); });
    const antes = medir();
    const t0 = Date.now();
    nx.iniciar();
    while ((nx.sesiones.resumenEstados().abierta ?? 0) < n + 1) await esperar(50);
    const tArranque = Date.now() - t0;
    const abiertas = medir();

    // Tráfico: 20.000 mensajes (mitad comandos) repartidos entre las sesiones
    const t1 = Date.now();
    const cpu0 = process.cpuUsage();
    for (let i = 0; i < MSJ; i++) {
        const s = sockets[i % sockets.length]!;
        const m: MensajeEntrante = { key: { id: 'L' + i, remoteJid: `5731${String(i % USUARIOS).padStart(8, '0')}@s.whatsapp.net`, fromMe: false },
            message: { conversation: i % 2 ? 'hola' : '#balance' }, messageTimestamp: Math.floor(Date.now() / 1000) };
        s.ev.emit('messages.upsert', { type: 'notify', messages: [m] });
        if (i % 2000 === 0) await esperar(1);
    }
    while (nx.plan.estadisticas().enCurso > 0 || nx.plan.estadisticas().esperando.some((x) => x > 0)) await esperar(20);
    const tTrafico = Date.now() - t1;
    const cpu = process.cpuUsage(cpu0);
    const despues = medir();
    const st = nx.mensajes.estadisticas;
    console.log(JSON.stringify({
        sesiones: n,
        arranqueMs: tArranque,
        heapPorSesionKB: Math.round(((abiertas.heap - antes.heap) * 1024 / n) * 10) / 10,
        heapTrasTraficoMB: Math.round(despues.heap * 10) / 10,
        rssMB: Math.round(despues.rss),
        mensajes: MSJ, usuarios: USUARIOS, traficoMs: tTrafico, comandos: st.comandos, limitados: st.limitados, errores: st.errores,
        cpuMs: Math.round((cpu.user + cpu.system) / 1000), latenciaComandoMs: st.latenciaMs,
    }));
    await nx.apagar();
    sockets.length = 0;
}
