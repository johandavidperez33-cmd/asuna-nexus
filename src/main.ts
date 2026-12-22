import { cliente } from './cliente/api.ts';
// Arranque de Asuna Nexus en el servidor.
import { leerConfig, ErrorConfig } from './config.ts';
import { crearLogger } from './core/logger.ts';
import { Nexus } from './nexus.ts';
import { REGISTROS } from './plugins/index.ts';
import { crearCaches, fabricaBaileys } from './sessions/baileys.ts';
import { PuertaAdmin } from './admin/gateway.ts';
import { descargadorBaileys } from './media/descargador.ts';
import path from 'node:path';

let cfg;
try {
    cfg = leerConfig();
} catch (e) {
    if (e instanceof ErrorConfig) { console.error('❌ ' + e.message); process.exit(78); }
    throw e;
}
if (process.getuid?.() === 0 && process.env.NEXUS_PERMITIR_ROOT !== '1') {
    console.error('❌ No ejecutes Asuna Nexus como root. Usa el usuario "asuna" (ver deploy/instalar.sh).');
    process.exit(77);
}

const log = crearLogger(cfg.nivelLog);
const fabrica = fabricaBaileys(path.join(cfg.dirDatos, 'sesiones'), crearCaches(), log, cfg.claveBoveda);
const nexus = new Nexus(cfg, fabrica, REGISTROS, log, { descargador: descargadorBaileys });
const puerta = new PuertaAdmin(nexus, cfg.admin, log.child({ modulo: 'admin' }));

nexus.iniciar();
// Un trabajador solo atiende sub-bots: las APIs y el bot principal viven en el proceso completo.
const trabajador = cfg.rol === 'trabajador';
const movil=!trabajador && process.env.CLAVE_CLIENTE ? cliente(nexus,process.env.CLAVE_CLIENTE).listen(8788,"127.0.0.1") : undefined;
if (!trabajador) {
    const puerto = await puerta.escuchar();
    log.info({ host: cfg.admin.host, puerto }, 'API de administración escuchando');
}

let apagando = false;
async function apagar(senal: string, codigo = 0): Promise<void> {
    if (apagando) return;
    apagando = true;
    log.info({ senal }, 'apagando en orden…');
    const forzar = setTimeout(() => process.exit(1), 15_000);
    forzar.unref();
    movil?.close();
    await puerta.cerrar().catch(() => {});
    await nexus.apagar().catch((e: Error) => log.error({ err: e.message }, 'error al apagar'));
    process.exit(codigo);
}
process.on('SIGTERM', () => void apagar('SIGTERM'));
process.on('SIGINT', () => void apagar('SIGINT'));
process.on('unhandledRejection', (e) => log.error({ err: (e as Error)?.message ?? String(e) }, 'promesa rechazada sin manejar'));
process.on('uncaughtException', (e) => {
    // Estado desconocido: se registra la causa y se sale con código de fallo. Con 0, systemd (Restart=on-failure)
    // creería que fue un apagado normal y dejaría el bot apagado.
    log.fatal({ err: e.message, stack: e.stack }, 'error no capturado');
    void apagar('uncaughtException', 1);
});
