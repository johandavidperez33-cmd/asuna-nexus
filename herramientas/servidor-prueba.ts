// Servidor de PRUEBA (sockets falsos, sin WhatsApp) para probar la app Android contra la API real.
// Uso: node herramientas/servidor-prueba.ts 8798 "clave-de-prueba"
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import { PuertaAdmin } from '../src/admin/gateway.ts';
import { sha256 } from '../src/admin/auth.ts';
import { SocketFalso, configPrueba, dirTemporal } from '../test/falso.ts';

const puerto = Number(process.argv[2] ?? 8798);
const clave = process.argv[3] ?? 'clave-de-prueba';
const cfg = configPrueba(dirTemporal());
cfg.admin.claveHash = sha256(clave);
cfg.admin.puerto = puerto;
const log = crearLogger('warn');
const nx = new Nexus(cfg, async () => { const s = new SocketFalso(); setTimeout(() => s.pedirQr(), 5); return s; }, REGISTROS, log);
nx.db.tocarUsuario('573000000088@s.whatsapp.net', 'Usuario de prueba');
nx.db.tocarGrupo('120363000000000099@g.us');
nx.iniciar();
await new PuertaAdmin(nx, cfg.admin, log).escuchar();
console.log(`🧪 Servidor de prueba en http://127.0.0.1:${puerto}`);
