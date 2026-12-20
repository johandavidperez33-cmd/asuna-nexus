// Motor de mensajes: recibe lo que llega de TODAS las sesiones y decide qué comando correr.
// - Deduplicación: si varios bots están en el mismo grupo, el mismo mensaje se atiende UNA sola vez.
// - Límite por usuario (anti-abuso) y espera entre usos de cada comando.
// - Orden por conversación: en un mismo chat los comandos se atienden uno detrás de otro.
// - Todo pasa por el planificador (prioridades, colas acotadas y tiempo máximo).
// - No se guarda el contenido de los mensajes: solo contadores.

import { CacheLRU } from '../core/cache.ts';
import { Latencias } from '../core/latencias.ts';
import { ColaLlena, TareaVencida, type Planificador } from '../core/scheduler.ts';
import type { Logger } from '../core/logger.ts';
import type { Almacen } from '../storage/db.ts';
import type { MotorPlugins, Servicios, Contexto } from '../plugins/runtime.ts';

/** Forma mínima de un mensaje de Baileys que se usa aquí. */
export interface MensajeEntrante {
    key: { id?: string | null; remoteJid?: string | null; fromMe?: boolean | null; participant?: string | null };
    pushName?: string | null;
    message?: Record<string, any> | null;
    messageTimestamp?: number | { toNumber(): number } | null;
}

export interface EnvioMinimo {
    sendMessage(jid: string, contenido: Record<string, unknown>, opciones?: Record<string, unknown>): Promise<unknown>;
    groupMetadata?(jid: string): Promise<{ participants: { id: string; admin?: string | null; phoneNumber?: string }[] }>;
    user?: { id: string } | undefined;
}

/** Descarga el contenido de un mensaje con medio. Se inyecta (Baileys en producción, falso en pruebas). */
export type Descargador = (contenido: Record<string, any>, tipo: 'image' | 'video' | 'sticker' | 'audio', maxBytes: number) => Promise<Buffer>;

const TIPOS_MEDIO = { imageMessage: ['imagen', 'image'], videoMessage: ['video', 'video'], stickerMessage: ['sticker', 'sticker'], audioMessage: ['audio', 'audio'] } as const;

/** Busca un medio en el mensaje o, si no hay, en el mensaje citado. */
export function buscarMedio(m: Record<string, any> | null | undefined): { clave: keyof typeof TIPOS_MEDIO; contenido: Record<string, any> } | null {
    if (!m) return null;
    const interior = m.ephemeralMessage?.message ?? m.viewOnceMessage?.message ?? m.viewOnceMessageV2?.message;
    if (interior) return buscarMedio(interior);
    for (const k of Object.keys(TIPOS_MEDIO) as (keyof typeof TIPOS_MEDIO)[]) if (m[k]) return { clave: k, contenido: m[k] };
    const citado = m.extendedTextMessage?.contextInfo?.quotedMessage ?? m.imageMessage?.contextInfo?.quotedMessage;
    return citado ? buscarMedio(citado) : null;
}

export interface OpcionesMotor {
    prefijos: string[];
    owners: string[];
    /** Comandos por usuario en una ventana de 10 s. */
    maxPorUsuario: number;
    /** Comandos esperando por chat. */
    maxPorChat: number;
    /** Ignora mensajes más viejos que esto (los que llegan atrasados tras reconectar). */
    maxAntiguedadS: number;
}

export interface EstadisticasMotor {
    recibidos: number;
    comandos: number;
    duplicados: number;
    limitados: number;
    errores: number;
    descartados: number;
}

export function extraerTexto(m: Record<string, any> | null | undefined): string {
    if (!m) return '';
    const interior = m.ephemeralMessage?.message ?? m.viewOnceMessage?.message ?? m.viewOnceMessageV2?.message ?? m.documentWithCaptionMessage?.message;
    if (interior) return extraerTexto(interior);
    return String(m.conversation ?? m.extendedTextMessage?.text ?? m.imageMessage?.caption ?? m.videoMessage?.caption
        ?? m.buttonsResponseMessage?.selectedButtonId ?? m.listResponseMessage?.singleSelectReply?.selectedRowId
        ?? m.templateButtonReplyMessage?.selectedId ?? '');
}

const numeroDe = (jid: string) => jid.split('@')[0]!.split(':')[0]!.replace(/\D/g, '');

export class MotorMensajes {
    #vistos = new CacheLRU<string, true>({ max: 50_000, ttlMs: 10 * 60_000 });
    #usoUsuario = new CacheLRU<string, number[]>({ max: 20_000, ttlMs: 10_000 });
    #enfriamientos = new CacheLRU<string, number>({ max: 50_000, ttlMs: 10 * 60_000 });
    #admins = new CacheLRU<string, Set<string>>({ max: 2_000, ttlMs: 5 * 60_000 });
    #cadenas = new Map<string, { cola: Promise<void>; n: number }>();
    #latencias = new Latencias(2048);
    #stats: EstadisticasMotor = { recibidos: 0, comandos: 0, duplicados: 0, limitados: 0, errores: 0, descartados: 0 };
    #o: OpcionesMotor;
    #plugins: MotorPlugins;
    #plan: Planificador;
    #db: Almacen;
    #log: Logger;
    #servicios: Servicios;
    alContar?: (sesionId: string) => void;
    descargador?: Descargador;

    constructor(o: OpcionesMotor, plugins: MotorPlugins, plan: Planificador, db: Almacen, servicios: Servicios, log: Logger) {
        this.#o = o;
        this.#plugins = plugins;
        this.#plan = plan;
        this.#db = db;
        this.#servicios = servicios;
        this.#log = log;
    }

    get estadisticas(): EstadisticasMotor & { latenciaMs: ReturnType<Latencias['percentiles']> } {
        return { ...this.#stats, latenciaMs: this.#latencias.percentiles() };
    }

    /** Recorta cachés cuando hay presión de memoria. */
    recortarCaches(fraccion: number): void {
        this.#usoUsuario.recortar(fraccion);
        this.#enfriamientos.recortar(fraccion);
        this.#admins.recortar(fraccion);
    }

    /** Punto de entrada: un mensaje recibido por la sesión `sesionId`. Nunca lanza errores. */
    recibir(sesionId: string, sock: EnvioMinimo, msg: MensajeEntrante): void {
        try {
            this.#recibir(sesionId, sock, msg);
        } catch (e) {
            this.#stats.errores++;
            this.#log.error({ sesion: sesionId, err: (e as Error).message }, 'error procesando mensaje');
        }
    }

    #recibir(sesionId: string, sock: EnvioMinimo, msg: MensajeEntrante): void {
        const chat = msg.key.remoteJid;
        if (!chat || msg.key.fromMe || chat === 'status@broadcast' || chat.endsWith('@newsletter')) return;
        this.#stats.recibidos++;
        const ts = typeof msg.messageTimestamp === 'number' ? msg.messageTimestamp : msg.messageTimestamp?.toNumber?.() ?? 0;
        if (ts && Date.now() / 1000 - ts > this.#o.maxAntiguedadS) return;

        const texto = extraerTexto(msg.message).trim();
        const prefijo = this.#o.prefijos.find((p) => texto.startsWith(p));
        if (!prefijo) return;
        const [nombre = '', ...args] = texto.slice(prefijo.length).trim().split(/\s+/);
        const ficha = this.#plugins.buscar(nombre);
        if (!ficha) return;

        // El mismo mensaje llega a cada bot del grupo: solo lo atiende el primero.
        const clave = `${chat}|${msg.key.id ?? ''}`;
        if (this.#vistos.has(clave)) { this.#stats.duplicados++; return; }
        this.#vistos.set(clave, true);
        // También en disco: si el servidor se reinició y WhatsApp vuelve a entregar el mensaje, no se repite.
        if (!this.#db.marcarProcesado(clave)) { this.#stats.duplicados++; return; }
        const t0 = performance.now();

        const esGrupo = chat.endsWith('@g.us');
        const remitente = (esGrupo ? msg.key.participant : chat) ?? '';
        const numero = numeroDe(remitente);
        const esOwner = this.#o.owners.includes(numero);

        if (!esOwner && !this.#dentroDelLimite(remitente)) { this.#stats.limitados++; return; }

        const usuario = this.#db.usuario(remitente);
        if (usuario && !usuario.activo && !esOwner) return;
        const grupo = esGrupo ? this.#db.grupo(chat) : undefined;
        if (grupo && !grupo.activo && !esOwner) return;
        if (esGrupo && !grupo) this.#db.tocarGrupo(chat); // primera vez: aparece en la lista de la app

        const responder = async (t: string, menciones: string[] = []) => {
            await sock.sendMessage(chat, { text: t, mentions: menciones }, { quoted: msg });
        };

        if (ficha.soloGrupo && !esGrupo) { void responder('👥 Este comando solo funciona en grupos.').catch(() => {}); return; }
        if (ficha.permiso === 'owner' && !esOwner) { void responder('👑 Solo el *Owner* puede usar este comando.').catch(() => {}); return; }

        const disp = this.#plugins.disponible(ficha.id);
        if (!disp.ok) { void responder(`🛠️ *${prefijo}${nombre}* está ${disp.motivo} por ahora.`).catch(() => {}); return; }

        if (ficha.enfriamientoMs && !esOwner) {
            const k = `${remitente}|${ficha.id}`;
            const hasta = this.#enfriamientos.get(k) ?? 0;
            if (hasta > Date.now()) {
                const s = Math.ceil((hasta - Date.now()) / 1000);
                void responder(`⏳ Espera *${s} s* para usar *${prefijo}${nombre}* otra vez.`).catch(() => {});
                return;
            }
            this.#enfriamientos.set(k, Date.now() + ficha.enfriamientoMs, ficha.enfriamientoMs);
        }

        // Orden por conversación + límite de comandos esperando por chat
        const cadena = this.#cadenas.get(chat) ?? { cola: Promise.resolve(), n: 0 };
        if (cadena.n >= this.#o.maxPorChat) { this.#stats.descartados++; return; }
        cadena.n++;
        this.#cadenas.set(chat, cadena);
        this.#stats.comandos++;
        this.#db.tocarUsuario(remitente, msg.pushName ?? '');
        this.alContar?.(sesionId);

        cadena.cola = cadena.cola.then(() => this.#plan.encolar({
            prioridad: ficha.prioridad,
            nombre: ficha.id,
            timeoutMs: ficha.timeoutMs,
            ejecutar: async (senal) => {
                const esAdmin = esOwner || (esGrupo && ficha.permiso === 'admin' ? await this.#esAdmin(sock, chat, remitente) : false);
                if (ficha.permiso === 'admin' && !esAdmin) { await responder('🛡️ Solo los *admins* del grupo pueden usar este comando.'); return; }
                const ctx: Contexto = {
                    sesionId, chat, remitente, numero, nombre: msg.pushName ?? '', esGrupo, esOwner, esAdmin,
                    comando: nombre.toLowerCase(), args, texto, prefijo, db: this.#db, senal, servicios: this.#servicios,
                    responder,
                    enviar: async (contenido) => { await sock.sendMessage(chat, contenido, { quoted: msg }); },
                    medio: async () => {
                        const hallado = buscarMedio(msg.message);
                        if (!hallado || !this.descargador) return null;
                        const [tipo, tipoWa] = TIPOS_MEDIO[hallado.clave];
                        const declarado = Number(hallado.contenido.fileLength ?? 0);
                        if (declarado > 25 * 1024 * 1024) throw new Error('El archivo es demasiado grande (máx. 25 MB)');
                        return { datos: await this.descargador(hallado.contenido, tipoWa, 25 * 1024 * 1024), tipo };
                    },
                    reaccionar: async (emoji) => { await sock.sendMessage(chat, { react: { text: emoji, key: msg.key } }); },
                };
                await this.#plugins.ejecutar(ficha.id, ctx);
            },
        })).catch(async (e: unknown) => {
            if (e instanceof ColaLlena) { this.#stats.descartados++; await responder('🌙 Estoy muy ocupada ahora mismo. Intenta en un momento.').catch(() => {}); return; }
            this.#stats.errores++;
            this.#log.warn({ sesion: sesionId, plugin: ficha.id, err: (e as Error).message }, 'falló un comando');
            const texto = e instanceof TareaVencida ? '⌛ El comando tardó demasiado. Intenta otra vez.' : '😵 Algo falló con ese comando. Ya quedó anotado.';
            await responder(texto).catch(() => {});
        }).finally(() => {
            this.#latencias.anotar(performance.now() - t0);
            if (--cadena.n === 0 && this.#cadenas.get(chat) === cadena) this.#cadenas.delete(chat);
        });
    }

    #dentroDelLimite(remitente: string): boolean {
        const ahora = Date.now();
        const usos = (this.#usoUsuario.get(remitente) ?? []).filter((t) => ahora - t < 10_000);
        if (usos.length >= this.#o.maxPorUsuario) return false;
        usos.push(ahora);
        this.#usoUsuario.set(remitente, usos);
        return true;
    }

    async #esAdmin(sock: EnvioMinimo, grupo: string, remitente: string): Promise<boolean> {
        let admins = this.#admins.get(grupo);
        if (!admins && sock.groupMetadata) {
            try {
                const md = await sock.groupMetadata(grupo);
                admins = new Set();
                for (const p of md.participants) if (p.admin) { admins.add(p.id); if (p.phoneNumber) admins.add(p.phoneNumber); }
                this.#admins.set(grupo, admins);
            } catch {
                return false;
            }
        }
        return !!admins?.has(remitente);
    }

    /** Si cambian los admins de un grupo, se olvida la lista guardada. */
    olvidarAdmins(grupo: string): void {
        this.#admins.delete(grupo);
    }
}
