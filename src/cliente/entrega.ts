import type { Nexus } from '../nexus.ts';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cuenta, type Cuenta, type Cuentas } from './cuentas.ts';
import type { Almacen } from '../storage/db.ts';

export const MIME_APK = 'application/vnd.android.package-archive';
const instrucciones = `💜 *Asuna Nexus · Tu número ya está vinculado*

🍎 *iPhone o versión web*
Abre este enlace en Safari. No necesitas el APK.
https://asunabot.com/cliente/
Para tenerlo a mano, toca *Compartir → Añadir a pantalla de inicio*.

🔐 *Activa tu bot*
1. Elige *Registrarme*. Usa el número vinculado con el código de país una sola vez.
2. Crea un PIN de 4 dígitos y solicita el código.
3. El código llega a este mismo chat, el tuyo contigo. Vuelve a la misma app o pestaña e introduce los 6 dígitos antes de 5 minutos.
4. Toca *Activar bot* y abre el panel para configurar tus grupos.

¿Ya tienes cuenta? Inicia sesión con tu número y PIN. Nunca compartas tu PIN ni los códigos.

🤖 *Android*
Descarga Asuna.apk de este chat, ábrelo y toca *Instalar* y luego *Abrir*. Si Android bloquea la instalación, usa la versión web sin cambiar la seguridad del teléfono.`;

export function cargarApk(env: NodeJS.ProcessEnv, avisar: (motivo: string) => void): Buffer | null {
    const { APK_CLIENTE, SHA256_CLIENTE, PILOTO_VALIDADO } = env;
    let motivo = '';
    if (env.ASUNA_PRUEBA_ID) motivo = 'La entrega general requiere salir del modo de prueba';
    else if (PILOTO_VALIDADO !== 'si') motivo = 'Falta PILOTO_VALIDADO=si';
    else if (!APK_CLIENTE) motivo = 'Falta APK_CLIENTE';
    else if (!SHA256_CLIENTE) motivo = 'Falta SHA256_CLIENTE';
    else {
        try {
            const apk = readFileSync(APK_CLIENTE);
            if (apk.length && createHash('sha256').update(apk).digest('hex') === SHA256_CLIENTE) return apk;
            motivo = 'APK vacío o SHA256_CLIENTE incorrecto';
        } catch {
            motivo = 'No se puede leer APK_CLIENTE';
        }
    }
    avisar(motivo);
    return null;
}

type ConAviso = Cuenta & { avisoWeb?: Cuenta['entrega'] };
type Privado = (numero: string, mensaje: Record<string, unknown>) => Promise<void>;

/**
 * El titular perdió la app o los pasos: se le vuelven a mandar a su propio chat (máximo cada 2 minutos).
 * Devuelve false si su cuenta no está esperando activación o lo pidió hace muy poco.
 */
export function pedirReenvio(db: Almacen, numero: string): boolean {
    const s = db.sesionPorNumero(numero), c = s && cuenta(db, s.id) as ConAviso | null;
    if (!s?.activa || s.tipo !== 'subbot' || c?.fase !== 'pendiente' || c.numero !== numero || c.dueno !== s.dueno || process.env.ASUNA_PRUEBA_ID) return false;
    const ahora = Date.now();
    if (ahora - db.dato<number>('reenvioCliente', s.id, 0) < 120_000) return false;
    db.guardarDato('reenvioCliente', s.id, ahora);
    const { entrega: _e, avisoWeb: _a, ...resto } = c;
    db.guardarDato('cliente', s.id, resto);
    return true;
}

// Todo sale desde la sesión del propio titular hacia su propio chat ("Tú"): el bot oficial nunca le escribe
// a un número desconocido, porque WhatsApp puede bloquearlo por eso.
// Un aviso web nunca consume intentos del documento. Al habilitar el APK se
// reanuda la entrega a las cuentas que aún no han completado la activación.
export async function entregarPendiente(auth: Cuentas, apk: Buffer | null, privado: Privado, recienVinculado?: string, abierta: (id: string) => boolean = () => true) {
    const ahora = Date.now();
    for (const id of recienVinculado ? [recienVinculado] : auth.db.clientesPorAvisar(!!apk, 1000)) {
        if (!abierta(id)) continue; // sin conexión no se gasta un intento: sale cuando vuelva
        const c: ConAviso | null = auth.resolver(id);
        if (c?.fase !== 'pendiente' || c.entrega?.lista) continue;
        const documento = apk && (c.entrega?.veces ?? 0) < 3 && (c.entrega?.siguiente ?? 0) <= ahora;
        const canal = documento ? 'entrega' : 'avisoWeb';
        const previo = c[canal];
        if (previo?.lista || (previo?.veces ?? 0) >= 3 || (previo?.siguiente ?? 0) > ahora) continue;
        const veces = (previo?.veces ?? 0) + 1;
        const intento = { veces, siguiente: ahora + (veces === 1 ? 60_000 : 600_000) };
        auth.db.guardarDato('cliente', id, { ...c, [canal]: intento });
        const enlace = apk ? '\nDescarga para Android: https://asunabot.com/cliente/Asuna.apk' : '';
        try {
            await privado(c.numero, documento ? {
                document: apk, fileName: 'Asuna.apk', mimetype: MIME_APK, caption: instrucciones,
            } : {
                text: '💜 Tu número ya está vinculado. Activa tu sub-bot en https://asunabot.com/cliente/' +
                    '\nElige Registrarme o inicia sesión con tu PIN y toca Activar bot. Nunca compartas tus códigos.' + enlace,
            });
        } catch {
            auth.db.incidente('aviso', 'cliente.envio', `Falló ${canal}, intento ${intento.veces} de 3`);
            return;
        }
        const actual: ConAviso | null = auth.resolver(id);
        if (actual?.[canal]?.siguiente === intento.siguiente) {
            auth.db.guardarDato('cliente', id, { ...actual, [canal]: { ...intento, lista: true } });
        }
        return;
    }
}

const actualizacion = `📲 *Asuna Nexus · Hay una app nueva para tu bot*

1. Descarga Asuna.apk de este chat, ábrelo y toca *Instalar*. Se instala encima de la que tienes.
2. Si Android dice que no se puede instalar, tienes una muy vieja: desinstálala e inténtalo otra vez.
3. Entra con tu número y tu PIN. ¿No tienes cuenta? Toca *Crear cuenta*; el código llega a este mismo chat.

🔑 Ahora puedes cambiar tu PIN si lo olvidas, y la app te avisa cuando haya otra versión.
🤖 Tu bot sigue funcionando igual y no pierdes nada.
🍎 En iPhone usa https://asunabot.com/cliente/
🔐 Nunca compartas tu PIN ni tus códigos.`;

/**
 * App nueva para sub-bots que ya funcionan: el Owner los pone en la cola (datos 'envioApp') y sale uno por turno,
 * cada uno a su propio chat. Los anteriores al registro reciben además su cuenta, ya activa, para poder entrar.
 */
export async function enviarApp(auth: Cuentas, apk: Buffer | null, privado: Privado, titular: (id: string) => string | undefined): Promise<void> {
    if (!apk) return;
    const ahora = Date.now();
    for (const { clave: id, valor } of auth.db.datosDe<{ veces?: number; siguiente?: number }>('envioApp')) {
        const s = auth.db.sesion(id), veces = (valor.veces ?? 0) + 1;
        if (!s?.activa || s.tipo !== 'subbot' || !s.numero || veces > 3) { auth.db.borrarDato('envioApp', id); continue; }
        const jid = titular(id);
        if (!jid || (valor.siguiente ?? 0) > ahora) continue;
        // La cuenta solo se crea si el WhatsApp conectado es el del número registrado.
        if (!cuenta(auth.db, id) && new RegExp('^' + s.numero + '(:[0-9]+)?@s[.]whatsapp[.]net$').test(jid)) {
            auth.db.guardarDato('cliente', id, { numero: s.numero, dueno: s.dueno, fase: 'activa' });
        }
        auth.db.guardarDato('envioApp', id, { veces, siguiente: ahora + 600_000 });
        try {
            await privado(s.numero, { document: apk, fileName: 'Asuna.apk', mimetype: MIME_APK, caption: actualizacion });
            auth.db.borrarDato('envioApp', id);
            auth.db.auditar('sistema', 'cliente.app', id);
        } catch {
            auth.db.incidente('aviso', 'cliente.envio', `Falló la app nueva, intento ${veces} de 3`);
        }
        return;
    }
}

export function iniciarEntregas(n: Nexus, auth: Cuentas, apk: Buffer | null, privado: Privado, esperaMs = 5_000) {
    // Al conectar el sub-bot se espera un momento (WhatsApp termina de sincronizar) y se envía. SQLite mantiene
    // los pendientes si se desconecta o se reinicia el servidor.
    const abierta = (id: string) => n.sesiones.conexion(id)?.estado === 'abierta';
    const esperas = new Set<NodeJS.Timeout>();
    const nuevos = new Set<string>();
    let ocupado = false;
    async function procesar() {
        if (cerrado || ocupado) return;
        ocupado = true;
        try {
            do {
                const id = nuevos.values().next().value;
                if (id !== undefined) nuevos.delete(id);
                await entregarPendiente(auth, apk, privado, id, abierta);
            } while (!cerrado && nuevos.size);
            if (!cerrado) await enviarApp(auth, apk, privado, (id) => abierta(id) ? (n.sesiones.conexion(id)?.socket as { user?: { id?: string } } | undefined)?.user?.id : undefined);
        } finally {
            ocupado = false;
        }
    }
    let cerrado = false;
    const alAbrir = (id: string, estado: string) => {
        if (estado !== 'abierta' || id === 'principal') return;
        // ConexionSesion emite el estado antes de que Nexus valide al titular
        // en el mismo evento de WhatsApp. Esperamos a que acabe ese evento.
        const reloj = setTimeout(() => {
            esperas.delete(reloj);
            const c = cerrado ? null : auth.resolver(id);
            if (c?.fase !== 'pendiente' || c.entrega?.lista) return;
            nuevos.add(id);
            procesar().catch((e: Error) => console.warn('cliente_apk: ' + e.message));
        }, esperaMs);
        reloj.unref();
        esperas.add(reloj);
    };
    n.sesiones.on('estado', alAbrir);
    const cancelar = () => { cerrado = true; n.sesiones.off('estado', alAbrir); };
    const reloj = setInterval(() => { procesar().catch((e: Error) => console.warn('cliente_apk: ' + e.message)); }, 30_000);
    reloj.unref();
    return () => { cancelar(); nuevos.clear(); esperas.forEach(clearTimeout); clearInterval(reloj); };
}
