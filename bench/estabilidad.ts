// Prueba de estabilidad con sockets falsos: cortes de conexión al azar mientras llegan mensajes.
// Uso: node --expose-gc bench/estabilidad.ts [sesiones] [segundos]
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import type { MensajeEntrante } from '../src/messages/engine.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from '../test/falso.ts';

const gc = (globalThis as { gc?: () => void }).gc ?? (() => {});
const heap = () => { gc(); gc(); return +(process.memoryUsage().heapUsed / 1048576).toFixed(1); };
const N = Number(process.argv[2] ?? 300), SEG = Number(process.argv[3] ?? 60);
const CODIGOS = [408, 428, 515, 503, undefined]; // cortes que deben reconectar solos

const sockets: SocketFalso[] = [];
const nx = new Nexus(configPrueba(dirTemporal()), async () => { const s = new SocketFalso(); sockets.push(s); setImmediate(() => s.abrir()); return s; }, REGISTROS, crearLogger('silent'));
nx.db.transaccion(() => { for (let i = 0; i < N; i++) nx.db.crearSesion({ id: `sb-${i}`, tipo: 'subbot', numero: String(573100000000 + i), dueno: 'lab' }); });
nx.iniciar();
while ((nx.sesiones.resumenEstados().abierta ?? 0) < N + 1) await esperar(50);
const h0 = heap();
let cortes = 0, msj = 0, creados = 0;
const fin = Date.now() + SEG * 1000;
while (Date.now() < fin) {
    // La prueba no guarda sockets muertos (si no, la fuga sería del laboratorio y no del bot).
    for (let i = sockets.length - 1; i >= 0; i--) if (sockets[i]!.terminado) { sockets.splice(i, 1); creados++; }
    const vivos = sockets;
    for (let k = 0; k < 5; k++) { vivos[Math.floor(Math.random() * vivos.length)]?.cerrar(CODIGOS[k % CODIGOS.length]); cortes++; }
    for (let k = 0; k < 200; k++) {
        const s = vivos[Math.floor(Math.random() * vivos.length)];
        if (!s || s.terminado) continue;
        const u = Math.floor(Math.random() * 50_000);
        const lid = u % 3 === 0; // un tercio llega con número oculto
        const m: MensajeEntrante = {
            key: { id: `E${++msj}`, remoteJid: lid ? `${u}@lid` : `5731${String(u).padStart(8, '0')}@s.whatsapp.net`, fromMe: false,
                ...(lid ? { remoteJidAlt: `5731${String(u).padStart(8, '0')}@s.whatsapp.net` } : {}) },
            message: { conversation: msj % 2 ? 'hola' : '#balance' }, messageTimestamp: Math.floor(Date.now() / 1000),
        };
        s.ev.emit('messages.upsert', { type: 'notify', messages: [m] });
    }
    await esperar(200);
}
const t = Date.now();
while ((nx.sesiones.resumenEstados().abierta ?? 0) < N + 1 && Date.now() - t < 60_000) await esperar(100);
while (nx.plan.estadisticas().enCurso > 0) await esperar(50);
const st = nx.mensajes.estadisticas;
console.log(JSON.stringify({
    sesiones: N, segundos: SEG, cortes, mensajes: msj, estados: nx.sesiones.resumenEstados(), recuperacionMs: Date.now() - t,
    comandos: st.comandos, errores: st.errores, heapInicioMB: h0, heapFinMB: heap(), socketsCreados: creados + sockets.length,
    socketsVivos: sockets.filter((s) => !s.terminado).length,
}));
await nx.apagar();
process.exit(0);
