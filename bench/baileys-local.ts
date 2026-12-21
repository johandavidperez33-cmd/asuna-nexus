// Sockets REALES de Baileys contra un servidor WebSocket local que solo acepta la conexión (no es WhatsApp).
// Mide el costo mínimo por socket (sin sesión iniciada) y si queda memoria o archivos abiertos al cerrarlos.
// Uso: node --expose-gc bench/baileys-local.ts [sockets] [rondas]
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:http';
import type { Socket } from 'node:net';
import path from 'node:path';
import { crearLogger } from '../src/core/logger.ts';
import { crearCaches, fabricaBaileys } from '../src/sessions/baileys.ts';
import type { SocketMinimo } from '../src/sessions/connection.ts';
import { dirTemporal, esperar } from '../test/falso.ts';

const N = Number(process.argv[2] ?? 200), RONDAS = Number(process.argv[3] ?? 5);
const gc = (globalThis as { gc?: () => void }).gc ?? (() => {});
const fds = () => { try { return fs.readdirSync('/proc/self/fd').length; } catch { return -1; } };
const memoria = async () => { await esperar(500); gc(); gc(); const m = process.memoryUsage(); return { heapMB: +(m.heapUsed / 1048576).toFixed(1), rssMB: Math.round(m.rss / 1048576), fds: fds() }; };

const abiertos = new Set<Socket>();
const srv = createServer().on('upgrade', (req, s: Socket) => {
    abiertos.add(s); s.on('close', () => abiertos.delete(s)); s.on('error', () => {});
    s.on('data', (d) => { if (d[0] === 0x88) s.end(Buffer.from([0x88, 0])); }); // responde al cierre, como un servidor normal
    const k = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${k}\r\n\r\n`);
}).listen(0, '127.0.0.1');
await new Promise((ok) => srv.once('listening', ok));
const dir = dirTemporal(), puerto = (srv.address() as { port: number }).port;
const fabrica = fabricaBaileys(dir, crearCaches(), crearLogger('silent'), crypto.randomBytes(32), { waWebSocketUrl: `ws://127.0.0.1:${puerto}/`, connectTimeoutMs: 5_000 });

console.log(JSON.stringify({ inicio: await memoria() }));
for (let r = 1; r <= RONDAS; r++) {
    const socks: SocketMinimo[] = [];
    for (let i = 0; i < N; i++) { const s = await fabrica('s' + i); s.ev.on('connection.update', () => {}); socks.push(s); }
    await esperar(500);
    const conectados = abiertos.size, dentro = await memoria();
    // Igual que ConexionSesion al cerrar: quitar oyentes y terminar.
    await Promise.all(socks.map(async (s) => { s.ev.removeAllListeners(); await s.end(); }));
    socks.length = 0;
    await esperar(5_500); // Baileys suelta el socket cuando vence su tiempo de conexión
    console.log(JSON.stringify({ ronda: r, conectados, abiertos: dentro, cerrados: await memoria(), siguenConectados: abiertos.size }));
}
const uno = path.join(dir, 's0.db');
console.log(JSON.stringify({ archivoCredencialesKB: Math.round(fs.statSync(uno).size / 1024), wal: fs.existsSync(uno + '-wal') }));
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);
