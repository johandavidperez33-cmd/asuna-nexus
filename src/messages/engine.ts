import { telefonoSubbot, resolverTelefonoSubbot, diagnosticoTelefono, type FuenteTelefono } from './telefono-subbot.ts';
import { PROTECCIONES, claveAjuste, esSpam, linkDeWhatsApp, tieneLink, tipoDe, type Proteccion, type Ritmo } from './proteccion.ts';
import { cuentaLectura } from '../cliente/cuentas.ts';
import { ajuste } from '../core/ajustes.ts';
// Motor de mensajes: recibe lo que llega de TODAS las sesiones y decide qué comando correr.
// - Deduplicación: si varios bots están en el mismo grupo, el mismo mensaje se atiende UNA sola vez.
// - Límite por usuario (anti-abuso) y espera entre usos de cada comando.
// - Orden por conversación: en un mismo chat los comandos se atienden uno detrás de otro.
// - Todo pasa por el planificador (prioridades, colas acotadas y tiempo máximo).
// - No se guarda el contenido de los mensajes: solo contadores.

import { CacheLRU } from '../core/cache.ts';
import { Latencias } from '../core/latencias.ts';
import { ColaLlena, TareaVencida, Planificador } from '../core/scheduler.ts';
import type { Logger } from '../core/logger.ts';
import type { Almacen } from '../storage/db.ts';
import type { FichaPlugin, MotorPlugins, Servicios, Contexto, Respuesta } from '../plugins/runtime.ts';
import { decorar } from './estilo.ts';
import { MARCA_MENU, numeroDeMenu } from '../plugins/menu-numeros.ts';
import { objetoTienda, pareceComando, sugerirComando } from '../plugins/sugerir.ts';

/** Forma mínima de un mensaje de Baileys que se usa aquí. */
export interface MensajeEntrante {
    key: { id?: string | null; remoteJid?: string | null; fromMe?: boolean | null; participant?: string | null; participantAlt?: string | null; remoteJidAlt?: string | null };
    pushName?: string | null;
    message?: Record<string, any> | null;
    messageTimestamp?: number | { toNumber(): number } | null;
}

const arrobaDe = (jid: string) => '@' + jid.split('@')[0]!.split(':')[0];

export interface EnvioMinimo {
    sendMessage(jid: string, contenido: Record<string, unknown>, opciones?: Record<string, unknown>): Promise<unknown>;
    signalRepository?: FuenteTelefono['signalRepository'];
    groupMetadata?(jid: string): Promise<{ participants: { id: string; admin?: string | null; lid?: string; phoneNumber?: string }[]; subject?: string }>;
    profilePictureUrl?(jid: string, tipo?: 'preview' | 'image'): Promise<string | undefined>;
    user?: { id: string; lid?: string } | undefined;
    readMessages?(keys: unknown[]): Promise<void>;
    sendPresenceUpdate?(tipo: 'composing' | 'paused' | 'available', jid?: string): Promise<void>;
    groupParticipantsUpdate?(jid: string, jids: string[], accion: 'add' | 'remove' | 'promote' | 'demote'): Promise<unknown>;
    groupSettingUpdate?(jid: string, ajuste: 'announcement' | 'not_announcement' | 'locked' | 'unlocked'): Promise<void>;
    groupUpdateSubject?(jid: string, nombre: string): Promise<void>;
    groupUpdateDescription?(jid: string, descripcion?: string): Promise<void>;
    groupInviteCode?(jid: string): Promise<string | undefined>;
    groupRevokeInvite?(jid: string): Promise<string | undefined>;
    groupLeave?(jid: string): Promise<void>;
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

/** ¿La hora actual de Colombia (UTC-5) está dentro del horario? Inicio = fin significa todo el día. */
export function enHorario(inicio: number, fin: number, ahora = new Date()): boolean {
    if (inicio === fin) return true;
    const h = (ahora.getUTCHours() + 19) % 24;
    return inicio < fin ? h >= inicio && h < fin : h >= inicio || h < fin;
}

export type ModoBot = 'publico' | 'privado' | 'grupos' | 'chats' | 'pausa';
export interface ConfigSesion {
    modo: ModoBot;
    /** Prefijo propio de este bot ('' = los generales). */
    prefijo: string;
    nombre: string;
    /** Comandos (id de plugin) que este bot no atiende. */
    comandosOff: string[];
    /** Solo responde en estos grupos (vacío = en todos). */
    gruposPermitidos: string[];
    /** En grupos, solo los admins pueden usarlo. */
    soloAdmins: boolean;
    /** Horario en hora de Colombia: de `horaInicio` a `horaFin` (iguales = todo el día). */
    horaInicio: number;
    horaFin: number;
    /** Marca como leídos los mensajes que atiende. */
    autoLeer: boolean;
    /** Rechaza las llamadas de WhatsApp. */
    antiLlamadas: boolean;
    dueno: string;
    esSubbot: boolean;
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

/** contextInfo del mensaje (menciones y mensaje citado), esté en el tipo que esté. */
function contexto(m: Record<string, any> | null | undefined): Record<string, any> | undefined {
    if (!m) return undefined;
    const interior = m.ephemeralMessage?.message ?? m.viewOnceMessage?.message ?? m.viewOnceMessageV2?.message;
    if (interior) return contexto(interior);
    for (const v of Object.values(m)) if (v && typeof v === 'object' && (v as any).contextInfo) return (v as any).contextInfo;
    return undefined;
}

interface MiembrosGrupo { leido: number; /** Todas las identidades (número y LID) de cada admin. */ admins: Set<string>; /** Los admins como los muestra WhatsApp, uno por persona. */ lista: string[]; /** Identidad -> id con el que WhatsApp lista a esa persona. */ ids: Map<string, string> }
/** Mismo JID sin el número de dispositivo. */
const base = (jid: string) => jid.replace(/:\d+@/, '@');

type Escucha = { hasta: number; ficha: FichaPlugin; fn: (r: Respuesta) => Promise<boolean> | boolean };

const numeroDe = (jid: string) => jid.split('@')[0]!.split(':')[0]!.replace(/\D/g, '');

export class MotorMensajes {
    #spamCliente = new CacheLRU<string,number>({max:10000,ttlMs:10000});
    #vistos = new CacheLRU<string, true>({ max: 50_000, ttlMs: 10 * 60_000 });
    #usoUsuario = new CacheLRU<string, number[]>({ max: 20_000, ttlMs: 10_000 });
    #enfriamientos = new CacheLRU<string, number>({ max: 50_000, ttlMs: 10 * 60_000 });
    #admins = new CacheLRU<string, MiembrosGrupo>({ max: 2_000, ttlMs: 5 * 60_000 });
    #leyendoAdmins = new Map<string, Promise<MiembrosGrupo | null>>();
    /** Chats donde se mandó el menú hace poco: ahí un número suelto abre esa sección. */
    #menus = new CacheLRU<string, true>({ max: 20_000, ttlMs: 10 * 60_000 });
    /** Mensajes que son la respuesta a un menú (ya se comprobó): se atienden como #número. */
    #respuestaMenu = new WeakSet<object>();
    /** LID de cada Owner -> su número. Queda guardado: al Owner se le reconoce siempre. */
    #lidOwner = new Map<string, string>();
    #buscandoOwners = false;
    /** Owners elegidos en la app (además de los fijos de NEXUS_OWNERS). */
    #ownersExtra = new Set<string>();
    /** LID (identidad oculta de WhatsApp) -> número real, solo lo que la propia sesión ya conoce. Nunca se muestra. */
    #lidPn = new CacheLRU<string, string>({ max: 100_000, ttlMs: 24 * 60 * 60_000 });
    #reintentoLid = new WeakSet<object>();
    /** Números y LID de los bots conectados aquí. */
    #misBots = new Set<string>();
    /** Mensajes que la protección del grupo ya revisó y dejó pasar. */
    #revisados = new WeakSet<object>();
    /** Lo prohibido que trae cada mensaje (null = nada): el mismo mensaje llega a cada bot del grupo. */
    #prohibidos = new CacheLRU<string, { que: Proteccion | null }>({ max: 20_000, ttlMs: 60_000 });
    #ritmos = new CacheLRU<string, Ritmo>({ max: 20_000, ttlMs: 60_000 });
    /** grupo|persona a quien se advirtió hace poco: se le sigue borrando, sin llenar el grupo de avisos. */
    #advertidos = new CacheLRU<string, true>({ max: 20_000, ttlMs: 15_000 });
    #miembros = new CacheLRU<string, string[]>({ max: 1_000, ttlMs: 5 * 60_000 });
    /** chat → (clave → escucha). Solo chats con un juego en curso; se vacía solo al vencer. */
    #escuchas = new Map<string, Map<string, Escucha>>();
    /** chat|jid → hasta cuándo se borran sus mensajes (#secuestrar). Casi siempre vacío. */
    #silenciados = new Map<string, number>();
    /** Últimos mensajes de texto por grupo (solo en RAM, máx. 60 por grupo) para #resumen y #historia. */
    #recientes = new CacheLRU<string, { n: string; t: string }[]>({ max: 2_000, ttlMs: 6 * 60 * 60_000 });
    /** Grupos donde está el bot principal (en caché 30 s): para callar a los sub-bots ahí. */
    #gruposDelPrincipal: { set: Set<string>; hasta: number } = { set: new Set(), hasta: 0 };
    /** Palabras con nota de voz guardada (#guardaraudio), por grupo. Se relee cada minuto. */
    #disparadores = new CacheLRU<string, string[]>({ max: 5_000, ttlMs: 60_000 });
    #cadenas = new Map<string, { cola: Promise<void>; n: number }>();
    #latencias = new Latencias(2048);
    #stats: EstadisticasMotor = { recibidos: 0, comandos: 0, duplicados: 0, limitados: 0, errores: 0, descartados: 0 };
    #o: OpcionesMotor;
    #plugins: MotorPlugins;
    #plan: Planificador;
    /** Comandos lentos (descargas, IA…): fila propia, así nunca ocupan los lugares de los comandos rápidos. */
    #planLento = new Planificador({ concurrencia: 8, limitesCola: [100, 200, 200, 200, 100] });
    #db: Almacen;
    #log: Logger;
    #servicios: Servicios;
    alContar?: (sesionId: string) => void;
    /** Cada mensaje de grupo (también los que no son comandos): para #mensajes, #nivel, #temporada. Sin contenido. */
    alActividad?: (grupo: string, remitente: string) => void;
    /** Busca un LID en lo que ya saben los demás bots conectados. Devuelve el JID telefónico o ''. */
    buscarEnBots?: (lid: string) => Promise<string>;
    descargador?: Descargador;

    constructor(o: OpcionesMotor, plugins: MotorPlugins, plan: Planificador, db: Almacen, servicios: Servicios, log: Logger) {
        this.#o = o;
        this.#plugins = plugins;
        this.#plan = plan;
        this.#db = db;
        this.#servicios = servicios;
        this.#log = log;
        this.recargarOwners();
    }

    get estadisticas(): EstadisticasMotor & { latenciaMs: ReturnType<Latencias['percentiles']> } {
        return { ...this.#stats, latenciaMs: this.#latencias.percentiles() };
    }

    /** Recorta cachés cuando hay presión de memoria. */
    recortarCaches(fraccion: number): void {
        this.#usoUsuario.recortar(fraccion);
        this.#enfriamientos.recortar(fraccion);
        this.#lidPn.recortar(fraccion);
        this.#admins.recortar(fraccion);
        this.#miembros.recortar(fraccion);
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

    /** ¿Trae algo prohibido en este grupo? Si sí, se encarga (true); si resulta que la persona podía, lo vuelve a procesar. */
    #proteger(sesionId: string, sock: EnvioMinimo, chat: string, msg: MensajeEntrante, texto: string): boolean {
        const g = this.#db.grupo(chat);
        if (!g || g.activo !== 1) return false;
        const activa = (p: Proteccion) => !!g.ajustes[claveAjuste(p)];
        const id = `${chat}|${msg.key.id ?? ''}`, autor = msg.key.participant!;
        let visto = this.#prohibidos.get(id);
        if (!visto) {
            const tipo = tipoDe(msg.message);
            let que: Proteccion | null = null;
            if (tipo && activa(tipo)) que = tipo;
            else if (activa('links') && tieneLink(texto) && !this.#pideDescarga(sesionId, texto)) que = 'links';
            if (activa('spam') && (texto || tipo)) {
                const k = `${chat}|${this.#pnYa(autor, msg.key.participantAlt)}`;
                const r = this.#ritmos.get(k) ?? { t: [], texto: '', veces: 0, desde: 0 };
                this.#ritmos.set(k, r);
                if (esSpam(r, texto)) que ??= 'spam';
            }
            visto = { que };
            this.#prohibidos.set(id, visto);
        }
        const que = visto.que;
        if (!que) return false;
        void this.#castigar(sock, chat, msg, que, g.ajustes).catch((e: Error) => {
            this.#log.warn({ err: e.message }, 'no pude aplicar la protección del grupo');
            return true;
        }).then((hecho) => {
            if (hecho) return;
            this.#revisados.add(msg);
            this.recibir(sesionId, sock, msg);
        });
        return true;
    }

    /** Comando bloqueado en el grupo: borra el mensaje y advierte. false = era Owner/admin (déjalo usar). */
    async #bloquearComando(sock: EnvioMinimo, chat: string, msg: MensajeEntrante, ficha: FichaPlugin, prefijo: string): Promise<boolean> {
        const autor = msg.key.participant!;
        const persona = await this.#pn(sock, autor, chat, msg.key.participantAlt);
        // Lo que manda otro bot nuestro no se toca; lo que la persona escribe desde su teléfono sí.
        if (msg.key.id?.startsWith('3EB0') && (this.#misBots.has(persona) || this.#misBots.has(base(autor)) || this.#db.sesionPorNumero(numeroDe(persona)))) return false;
        if (this.#esOwner(persona) || await this.#esAdmin(sock, chat, autor, msg.key.participantAlt) !== false) return false;
        const k = `cmd|${chat}|${msg.key.id ?? ''}`;
        if (this.#vistos.has(k)) return true;              // ya lo hizo otro bot del grupo
        this.#vistos.set(k, true);
        if (!this.#db.marcarProcesado(k)) return true;
        // Solo borra si el bot es admin del grupo; si no, al menos advierte.
        const soyAdmin = sock.user?.id ? await this.#esAdmin(sock, chat, sock.user.id, sock.user.lid) : null;
        if (soyAdmin !== false) await sock.sendMessage(chat, { delete: msg.key }).catch(() => {});
        const nombre = ficha.nombres[0] ?? ficha.id;
        await sock.sendMessage(chat, { text: `✦ ━━ 『 🛡️ *COMANDO BLOQUEADO* 』 ━━ ✦\n\n> ${arrobaDe(persona)} aquí no se puede usar *${prefijo}${nombre}* 🚫\n> ⚠️ Esta es una *advertencia*.`, mentions: [persona] });
        return true;
    }

    /** #dl, #play, #web… necesitan un link: se permiten, salvo que inviten a otro grupo de WhatsApp. */
    #pideDescarga(sesionId: string, texto: string): boolean {
        if (linkDeWhatsApp(texto)) return false;
        const propio = this.configSesion(sesionId).prefijo;
        const prefijo = (propio ? [propio] : this.#o.prefijos).find((p) => texto.startsWith(p));
        const ficha = prefijo ? this.#plugins.buscar(texto.slice(prefijo.length).trim().split(/\s+/)[0] ?? '') : undefined;
        return !!ficha && (ficha.categoria === 'Descargas' || ['net.web', 'net.qr', 'util.captura'].includes(ficha.id));
    }

    /** Borra el mensaje y advierte. false = no se hizo nada (es admin, es un bot de aquí o este bot no es admin). */
    async #castigar(sock: EnvioMinimo, chat: string, msg: MensajeEntrante, que: Proteccion, aj: Record<string, unknown>): Promise<boolean> {
        const autor = msg.key.participant!;
        const persona = await this.#pn(sock, autor, chat, msg.key.participantAlt);
        // Lo que manda otro bot nuestro (menús, fotos). Lo que esa persona escribe desde su teléfono sí cuenta.
        if (msg.key.id?.startsWith('3EB0') && (this.#misBots.has(persona) || this.#misBots.has(base(autor)) || this.#db.sesionPorNumero(numeroDe(persona)))) return false;
        if (this.#esOwner(persona) || await this.#esAdmin(sock, chat, autor, msg.key.participantAlt) !== false) return false;
        if (sock.user?.id && await this.#esAdmin(sock, chat, sock.user.id, sock.user.lid) === false) return false;
        const k = `pr|${chat}|${msg.key.id ?? ''}`;
        if (this.#vistos.has(k)) return true; // ya lo hizo otro bot del grupo
        this.#vistos.set(k, true);
        if (!this.#db.marcarProcesado(k)) return true;
        await sock.sendMessage(chat, { delete: msg.key });
        const quien = `${chat}|${persona}`;
        const fuera = async () => { await sock.groupParticipantsUpdate?.(chat, [autor], 'remove'); };
        const { que: cosa, icono } = PROTECCIONES[que];
        let final = '> Borré tu mensaje. ⚠️ Esta es una *advertencia*.';
        if (que === 'links' && aj.antilink === 'kick') { await fuera(); final = '> 🚪 *Fuera del grupo.*'; }
        else {
            if (this.#advertidos.has(quien)) return true;
            this.#advertidos.set(quien, true);
            if (aj[claveAjuste('expulsar')]) {
                const n = this.#db.cambiarDato<Record<string, number>, number>('advertencias', chat, {}, (m) => {
                    const v = m[persona] = (m[persona] ?? 0) + 1;
                    if (v >= 3) delete m[persona];
                    return v;
                });
                if (n >= 3) { await fuera(); final = '> 🚪 Llegó a *3 advertencias*: fuera del grupo.'; }
                else final = `> Borré tu mensaje. ⚠️ Advertencia *${n}/3*: a la 3.ª sales del grupo.`;
            }
        }
        await sock.sendMessage(chat, { text: `✦ ━━ 『 🛡️ *ADVERTENCIA* 』 ━━ ✦\n\n> ${arrobaDe(persona)} aquí están prohibidos ${cosa} ${icono}\n${final}`.replace('prohibidos el', 'prohibido el').replace('prohibidos las', 'prohibidas las'), mentions: [persona] });
        return true;
    }

    #recibir(sesionId: string, sock: EnvioMinimo, msg: MensajeEntrante): void {
        const chat = msg.key.remoteJid;
        if (!chat || chat === 'status@broadcast' || chat.endsWith('@newsletter')) return;
        const propio = !!msg.key.fromMe;
        for (const j of [sock.user?.id, sock.user?.lid]) if (j && !this.#misBots.has(base(j))) this.#misBots.add(base(j));
        // Baileys usa emitOwnEvents: false. Solo aceptar comandos del dispositivo vinculado.
        const autorPropio = propio ? telefonoSubbot({ remoteJid: sock.user?.id ?? null }) : '';
        if (propio && (!autorPropio || !msg.key.id || !(this.configSesion(sesionId).esSubbot || this.#esOwner(autorPropio + '@s.whatsapp.net')))) return;
        // LID desconocido: se averigua el número una sola vez (almacén de la sesión o miembros del grupo) y se
        // vuelve a procesar. Las siguientes veces sale de la caché sin esperar.
        if (!propio && !this.#reintentoLid.has(msg)) {
            const g = chat.endsWith('@g.us');
            const crudo = (g ? msg.key.participant : chat) ?? '';
            if (crudo.endsWith('@lid') && this.#pnYa(crudo, g ? msg.key.participantAlt : msg.key.remoteJidAlt) === crudo) {
                this.#reintentoLid.add(msg);
                void this.#pn(sock, crudo, g ? chat : '').catch(() => crudo).then(() => this.recibir(sesionId, sock, msg));
                return;
            }
        }
        this.#stats.recibidos++;
        const ts = typeof msg.messageTimestamp === 'number' ? msg.messageTimestamp : msg.messageTimestamp?.toNumber?.() ?? 0;
        if (ts && Date.now() / 1000 - ts > this.#o.maxAntiguedadS) return;

        const texto = extraerTexto(msg.message).trim();
        const esGrupoAct = chat.endsWith('@g.us');
        const cliente=sesionId==='principal'?null:cuentaLectura(this.#db,sesionId);
        const general=cliente?.general, local=cliente?.grupos?.[chat];
        if(cliente){
            const sesion=this.#db.sesion(sesionId);
            const config=this.configSesion(sesionId);
            if(cliente.fase!=='activa'||!sesion?.activa||sesion.numero!==cliente.numero||sesion.dueno!==cliente.dueno||
                general?.apagado||local?.apagado||(!esGrupoAct&&general?.privado)||ajuste<boolean>('subbots.pausa')||
                (esGrupoAct&&ajuste<boolean>('subbots.calladoConPrincipal')&&this.#principalEnGrupo(chat))||
                config.modo==='pausa'||(esGrupoAct && (this.#db.grupo(chat)?.activo===0 ||
                (config.gruposPermitidos.length && !config.gruposPermitidos.includes(chat))))) return;
            if((general?.enlaces||local?.enlaces)&&/https?:|www[.]/i.test(texto)) return;
            if((general?.spam||local?.spam)&&texto){
                const k=JSON.stringify([sesionId,chat,msg.key.participant,texto.slice(0,200)]);
                const total=(this.#spamCliente.get(k)??0)+1;
                this.#spamCliente.set(k,total);
                if(total>=3) return;
            }
        }
        if (esGrupoAct && msg.key.participant && this.#silenciados.size) {
            // Se silencia por número o por LID: el mensaje puede llegar con cualquiera de los dos.
            for (const quien of new Set([base(msg.key.participant), this.#pnYa(msg.key.participant, msg.key.participantAlt)])) {
                const k = chat + '|' + quien;
                const hasta = this.#silenciados.get(k);
                if (hasta && hasta > Date.now()) { void sock.sendMessage(chat, { delete: msg.key }).catch(() => {}); return; }
                if (hasta) this.#silenciados.delete(k);
            }
        }
        if (!propio && esGrupoAct && msg.key.participant && !this.#revisados.has(msg) && this.#proteger(sesionId, sock, chat, msg, texto)) return;
        if (!propio && esGrupoAct && msg.key.participant) {
            const k = `a|${chat}|${msg.key.id ?? ''}`;
            if (!this.#vistos.has(k)) { this.#vistos.set(k, true); this.alActividad?.(chat, this.#pnYa(msg.key.participant, msg.key.participantAlt)); }
        }
        const cfg = this.configSesion(sesionId);
        const prefijos = cfg.prefijo ? [cfg.prefijo] : this.#o.prefijos;
        let prefijo = prefijos.find((p) => texto.startsWith(p));
        // Número suelto después del menú: se atiende igual que #número (mismos permisos y límites). Si responde al menú
        // es seguro; si no, primero se le ofrece a los juegos que estén esperando una respuesta.
        const opcion = prefijo ? '' : numeroDeMenu(texto);
        let pedido = '';
        if (opcion) {
            const citaMenu = MARCA_MENU.test(extraerTexto(contexto(msg.message)?.quotedMessage));
            if (citaMenu || this.#respuestaMenu.has(msg) || (this.#menus.has(chat) && (propio || !this.#hayEscuchas(chat)))) {
                pedido = opcion;
                prefijo = prefijos[0] ?? '#';
            }
        }
        if (!propio && esGrupoAct && texto && msg.key.participant && !this.#respuestaMenu.has(msg)) {
            const l = this.#recientes.get(chat) ?? [];
            l.push({ n: (msg.pushName ?? numeroDe(msg.key.participant)).slice(0, 40), t: texto.slice(0, 300) });
            if (l.length > 60) l.shift();
            this.#recientes.set(chat, l);
        }
        if (propio && !prefijo) return;
        if (!prefijo) {
            if (texto) { this.#probarDisparador(sock, chat, msg, texto); this.#probarEscuchas(sock, chat, msg, texto, opcion && this.#menus.has(chat) ? () => { this.#respuestaMenu.add(msg); this.recibir(sesionId, sock, msg); } : undefined); }
            return;
        }
        const [nombre = '', ...args] = pedido ? [pedido] : texto.slice(prefijo.length).trim().split(/\s+/);
        const ficha = this.#plugins.buscar(nombre);
        // Desde el propio número del sub-bot sí se puede apagar/prender (#subbot off), pero no crear otro
        const subOnOff = ficha?.id === 'subbot.code' && /^(off|on|apagar|prender|encender|stop|start|apagado)$/i.test(args[0] ?? '');
        if (propio && (!ficha || (ficha.id === 'subbot.code' && !subOnOff))) return;
        if (!ficha) { this.#sugerir(sesionId, sock, chat, msg, texto, prefijo, nombre, cfg); return; }
        // Comandos que el Owner bloqueó en ESTE grupo (solo el principal los vigila: borra el mensaje y advierte).
        if (sesionId === 'principal' && esGrupoAct && !propio && !this.#revisados.has(msg)) {
            const g = this.#db.grupo(chat);
            const bloq = g?.ajustes.comandosBloqueados as string[] | undefined;
            if (g?.activo === 1 && bloq?.includes(ficha.id)) {
                const f = ficha;
                void this.#bloquearComando(sock, chat, msg, f, prefijo).then((hecho) => {
                    if (hecho) return;                       // era Owner o admin: se le deja usar el comando
                    this.#revisados.add(msg);
                    this.recibir(sesionId, sock, msg);
                }).catch((e: Error) => this.#log.warn({ err: e.message }, 'no pude bloquear el comando'));
                return;
            }
        }
        if(general?.categorias?.includes(ficha.categoria)||local?.categorias?.includes(ficha.categoria)) return;
        if(ficha.id==='subbot.code' && sesionId!=='principal' && !subOnOff) return;
        // Con LID (número oculto) se usa el número real que conoce la sesión: así Owner, dueño, admins, dinero y
        // límites son de la misma persona escriba como escriba. Si no se conoce, queda el LID (sigue funcionando).
        const remitente = propio ? autorPropio + '@s.whatsapp.net'
            : this.#pnYa((esGrupoAct ? msg.key.participant : chat) ?? '', esGrupoAct ? msg.key.participantAlt : msg.key.remoteJidAlt);
        // #sub off: el dueño apagó SU sub-bot en este grupo. Se mira antes de "tomar" el mensaje para que otro bot lo atienda.
        if (esGrupoAct && ficha.id !== 'util.sub' && !subOnOff && this.#db.dato<string[]>('suboff', chat, []).includes(sesionId)) return;
        // Cómo "camina" este bot (lo maneja el Owner desde la app). Se mira antes de tomar el mensaje: si este bot
        // no puede, otro bot del grupo lo atiende.
        {
            const quien = remitente;
            const owner = this.#esOwner(quien);
            // Dueño: quien lo creó, o quien escribe desde el propio teléfono del sub-bot
            const dueno = propio || this.#esDueno(sesionId, cfg, numeroDe(quien));
            if (!owner) {
                // Con el sub-bot apagado, su dueño todavía puede prenderlo (#prenderbot / #mibot)
                const prender = dueno && (ficha.id === 'sub.prender' || ficha.id === 'sub.info' || subOnOff || (ficha.id === 'util.sub' && /^on$/i.test(args[0] ?? '')));
                if ((cfg.modo === 'pausa' && !prender) || (cfg.esSubbot && ajuste<boolean>('subbots.pausa'))) return;
                if (cfg.modo === 'privado' && !dueno) return;
                if (cfg.modo === 'grupos' && !esGrupoAct) return;
                if (cfg.modo === 'chats' && esGrupoAct) return;
                if (cfg.comandosOff.includes(ficha.id)) return;
                if (esGrupoAct && cfg.gruposPermitidos.length && !cfg.gruposPermitidos.includes(chat)) return;
                if (!enHorario(cfg.horaInicio, cfg.horaFin)) return;
            }
        }

        // El mismo mensaje llega a cada bot del grupo: solo lo atiende el primero.
        const clave = `${chat}|${msg.key.id ?? ''}`;
        if (this.#vistos.has(clave)) { this.#stats.duplicados++; return; }
        this.#vistos.set(clave, true);
        // También en disco: si el servidor se reinició y WhatsApp vuelve a entregar el mensaje, no se repite.
        if (!this.#db.marcarProcesado(clave)) { this.#stats.duplicados++; return; }
        const t0 = performance.now();

        const esGrupo = chat.endsWith('@g.us');
        const numero = numeroDe(remitente);
        const esOwner = this.#esOwner(remitente);

        // Anti privado: un no-Owner que manda COMANDOS al principal por privado recibe advertencia y, a la 3.ª, queda bloqueado.
        if (!esGrupo && !esOwner && sesionId === 'principal' && ajuste<boolean>('general.antiPriv')) {
            const u = this.#db.usuario(remitente);
            if (u && !u.activo) return; // ya bloqueado: no insistir
            const vez = this.#db.cambiarDato<Record<string, number>, number>('advPriv', 'principal', {}, (m) => (m[remitente] = (m[remitente] ?? 0) + 1));
            const aviso = (t: string) => void sock.sendMessage(chat, { text: this.#vestir(t) }, { quoted: msg }).catch(() => {});
            if (vez >= 3) {
                this.#db.asegurarUsuario(remitente);
                this.#db.actualizarUsuario(remitente, { activo: false });
                this.#db.cambiarDato<Record<string, number>, void>('advPriv', 'principal', {}, (m) => { delete m[remitente]; });
                this.#db.auditar('antipriv', 'usuario.bloquear', remitente);
                aviso('🚫 *Quedaste bloqueado* por seguir escribiéndome comandos por aquí.\n> Si fue un error, pídele a un administrador que te active.');
            } else {
                aviso(`🔒 *No me escribas comandos por aquí.*\n> ⚠️ Advertencia *${vez}/3*: a la 3.ª te *bloqueo*.`);
            }
            return;
        }
        if (!esGrupo && !esOwner && !this.#privado) return;
        if (!esOwner && !this.#dentroDelLimite(remitente)) { this.#stats.limitados++; return; }

        const usuario = this.#db.usuario(remitente);
        if (usuario && !usuario.activo && !esOwner) return;
        const grupo = esGrupo ? this.#db.grupo(chat) : undefined;
        if (grupo && !grupo.activo && !esOwner && ficha.id !== 'admin.bot') return;
        if (esGrupo && !grupo) this.#db.tocarGrupo(chat); // primera vez: aparece en la lista de la app

        const responder = async (t: string, menciones: string[] = []) => {
            await sock.sendMessage(chat, { text: this.#vestir(t, ficha), mentions: menciones }, { quoted: msg });
        };

        if (ficha.soloGrupo && !esGrupo) { void responder('👥 Este comando solo funciona en grupos.').catch(() => {}); return; }
        if (ficha.permiso === 'owner' && !esOwner) { void responder('👑 Solo el *Owner* puede usar este comando.').catch(() => {}); return; }

        const disp = this.#plugins.disponible(ficha.id);
        if (!disp.ok) { void responder(`🛠️ *${prefijo}${nombre}* está ${disp.motivo} por ahora.`).catch(() => {}); return; }

        let reserva: { clave: string; hasta: number } | undefined;
        let emitido = false;
        if (ficha.enfriamientoMs && !esOwner && !subOnOff && !pedido) {
            const k = `${remitente}|${ficha.id}`;
            const hasta = this.#enfriamientos.get(k) ?? 0;
            if (hasta > Date.now()) {
                const s = Math.ceil((hasta - Date.now()) / 1000);
                void responder(`⏳ Espera *${s} s* para usar *${prefijo}${nombre}* otra vez.`).catch(() => {});
                return;
            }
            if (ficha.id === 'subbot.code') reserva = { clave: k, hasta: Date.now() + ficha.enfriamientoMs };
            else this.#enfriamientos.set(k, Date.now() + ficha.enfriamientoMs, ficha.enfriamientoMs);
        }

        // Orden por conversación + límite de comandos esperando por chat
        // Comandos lentos (descargas, IA, stickers…) no hacen esperar a los demás del chat: van en la fila de quien los pidió.
        const claveCadena = ficha.timeoutMs > 15_000 ? `${chat}|${remitente}` : chat;
        const cadena = this.#cadenas.get(claveCadena) ?? { cola: Promise.resolve(), n: 0 };
        if (cadena.n >= this.#o.maxPorChat) { this.#stats.descartados++; return; }
        if (reserva) this.#enfriamientos.set(reserva.clave, reserva.hasta, ficha.enfriamientoMs!);
        cadena.n++;
        this.#cadenas.set(claveCadena, cadena);
        this.#stats.comandos++;
        this.#db.tocarUsuario(remitente, msg.pushName ?? '');
        this.alContar?.(sesionId);

        // Tiempo de respuesta elegido en la app: se suma al tiempo máximo del comando para no cortarlo.
        const rMin = ajuste<number>('general.retrasoMin'), rMax = Math.max(rMin, ajuste<number>('general.retrasoMax'));
        const espera = rMax > 0 && !esOwner ? rMin + Math.floor(Math.random() * (rMax - rMin + 1)) : 0;
        cadena.cola = cadena.cola.then(() => (ficha.timeoutMs > 15_000 ? this.#planLento : this.#plan).encolar({
            prioridad: ficha.prioridad,
            nombre: ficha.id,
            origen: sesionId,
            timeoutMs: ficha.timeoutMs + espera,
            ejecutar: async (senal) => {
                const ci = contexto(msg.message);
                if (cfg.autoLeer) void sock.readMessages?.([msg.key]).catch(() => {});
                const admin = esOwner || (esGrupo && (ficha.permiso === 'admin' || cfg.soloAdmins) ? await this.#esAdmin(sock, chat, remitente, propio ? null : msg.key.participant) : false);
                if (admin === null) { await responder('⚠️ WhatsApp no me dejó ver quiénes son *admins*. Intenta otra vez en unos segundos.'); return; }
                const esAdmin = admin;
                if (cfg.soloAdmins && esGrupo && !esAdmin && !this.#esDueno(sesionId, cfg, numero)) { await responder('🛡️ Este bot solo atiende a los *admins* del grupo.'); return; }
                if (ficha.permiso === 'admin' && !esAdmin) { await responder('🛡️ Solo los *admins* del grupo pueden usar este comando.'); return; }
                const ctx: Contexto = {
                    sesionId, chat, remitente, numero: ficha.id === 'subbot.code' || ficha.id === 'subbot.web' ? await this.#numeroParaCodigo(sock, msg.key) : numero, nombre: msg.pushName ?? '', esGrupo, esOwner, esAdmin,
                    comando: nombre.toLowerCase(), args, texto, prefijo, db: this.#db, senal, servicios: this.#servicios,
                    responder,
                    enviar: async (contenido) => { await sock.sendMessage(chat, this.#vestirContenido(contenido, ficha), { quoted: msg }); },
                    medio: async () => {
                        const hallado = buscarMedio(msg.message);
                        if (!hallado || !this.descargador) return null;
                        const [tipo, tipoWa] = TIPOS_MEDIO[hallado.clave];
                        const declarado = Number(hallado.contenido.fileLength ?? 0);
                        if (declarado > 25 * 1024 * 1024) throw new Error('El archivo es demasiado grande (máx. 25 MB)');
                        return { datos: await this.descargador(hallado.contenido, tipoWa, 25 * 1024 * 1024), tipo };
                    },
                    reaccionar: async (emoji) => { await sock.sendMessage(chat, { react: { text: emoji, key: msg.key } }); },
                    menciones: await Promise.all(((ci?.mentionedJid ?? []) as string[]).slice(0, 50).map((j) => this.#pn(sock, j, esGrupo ? chat : ''))),
                    citado: ci?.quotedMessage ? { remitente: await this.#pn(sock, String(ci.participant ?? ''), esGrupo ? chat : ''), crudo: String(ci.participant ?? ''), texto: extraerTexto(ci.quotedMessage), id: String(ci.stanzaId ?? '') } : null,
                    participantes: () => this.#participantes(sock, chat),
                    admins: async () => (esGrupo ? [...((await this.#miembrosDe(sock, chat))?.lista ?? [])] : []),
                    fotoPerfil: async (jid) => { try { return (await sock.profilePictureUrl?.(jid, 'image')) ?? null; } catch { return null; } },
                    recientes: () => [...(this.#recientes.get(chat) ?? [])],
                    enviarA: async (jid, contenido) => { await sock.sendMessage(jid, contenido); },
                    escuchar: (k, ms, fn) => {
                        const m = this.#escuchas.get(chat) ?? new Map<string, Escucha>();
                        m.set(k, { hasta: Date.now() + ms, fn, ficha });
                        this.#escuchas.set(chat, m);
                    },
                    grupo: {
                        soyAdmin: async () => (sock.user?.id ? this.#esAdmin(sock, chat, sock.user.id, sock.user.lid) : null),
                        participantes: async (jids, accion) => {
                            if (!sock.groupParticipantsUpdate) throw new Error('sin soporte');
                            // WhatsApp pide el mismo id con el que lista a la persona (número o LID).
                            const ids = accion === 'add' ? undefined : (await this.#miembrosDe(sock, chat))?.ids;
                            const r = await sock.groupParticipantsUpdate(chat, jids.map((j) => ids?.get(base(j)) ?? j), accion);
                            return (Array.isArray(r) ? r : []).map((x: { status?: unknown }) => String(x?.status ?? '200'));
                        },
                        ajuste: async (a) => { await sock.groupSettingUpdate?.(chat, a); },
                        nombre: async (t) => { await sock.groupUpdateSubject?.(chat, t); },
                        descripcion: async (t) => { await sock.groupUpdateDescription?.(chat, t); },
                        link: async () => (await sock.groupInviteCode?.(chat)) ?? null,
                        nuevoLink: async () => (await sock.groupRevokeInvite?.(chat)) ?? null,
                        salir: async () => { await sock.groupLeave?.(chat); },
                        borrar: async (id, participante) => {
                            const mio = [sock.user?.id, sock.user?.lid].some((j) => !!j && base(j) === base(participante));
                            await sock.sendMessage(chat, { delete: { remoteJid: chat, fromMe: mio, id, participant: participante } });
                        },
                        olvidarAdmins: () => this.olvidarAdmins(chat),
                    },
                    silenciar: (jid, ms) => { const k = chat + '|' + base(jid); if (ms > 0) this.#silenciados.set(k, Date.now() + Math.min(ms, 60 * 60_000)); else this.#silenciados.delete(k); },
                    dejarDeEscuchar: (k) => { const m = this.#escuchas.get(chat); m?.delete(k); if (m && !m.size) this.#escuchas.delete(chat); },
                };
                if (reserva) {
                    ctx.servicios = {
                        ...this.#servicios,
                        crearSubbot: async (telefono, titular) => {
                            const resultado = await this.#servicios.crearSubbot(telefono, titular);
                            emitido = true;
                            return resultado;
                        },
                    };
                }
                // Tiempo de respuesta elegido en la app (parece más humano). Con "escribiendo…" mientras espera.
                if (espera > 0) {
                    if (ajuste<boolean>('general.escribiendo')) void sock.sendPresenceUpdate?.('composing', chat).catch(() => {});
                    await new Promise<void>((ok) => { const t = setTimeout(ok, espera); senal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
                    if (senal.aborted) return;
                }
                if (cliente) {
                    const vigente=cuentaLectura(this.#db,sesionId);
                    if(vigente?.fase!=='activa'||vigente.sal!==cliente.sal||vigente.general?.apagado||
                        vigente.grupos?.[chat]?.apagado||ajuste<boolean>('subbots.pausa')) return;
                }
                await this.#plugins.ejecutar(ficha.id, ctx);
                if (ficha.id === 'menu') this.#menus.set(chat, true);
            },
        })).catch(async (e: unknown) => {
            if (e instanceof ColaLlena) { this.#stats.descartados++; await responder('🌙 Estoy muy ocupada ahora mismo. Intenta en un momento.').catch(() => {}); return; }
            this.#stats.errores++;
            this.#log.warn({ sesion: sesionId, plugin: ficha.id, err: (e as Error).message }, 'falló un comando');
            const texto = e instanceof TareaVencida ? '⌛ El comando tardó demasiado. Intenta otra vez.' : '😵 Algo falló con ese comando. Ya quedó anotado.';
            await responder(texto).catch(() => {});
        }).finally(() => {
            // Las solicitudes simultáneas se bloquean, pero un rechazo no consume los dos minutos.
            if (reserva && !emitido && this.#enfriamientos.get(reserva.clave) === reserva.hasta) {
                this.#enfriamientos.delete(reserva.clave);
            }
            this.#latencias.anotar(performance.now() - t0);
            if (--cadena.n === 0 && this.#cadenas.get(claveCadena) === cadena) this.#cadenas.delete(claveCadena);
        });
    }

    /**
     * Comando mal escrito: "🤔 *#stiker* no existe. ¿Quisiste decir *#sticker*?".
     * Si es un objeto de la tienda ("#escudo") explica cómo comprarlo; si nada se parece, dice que no existe.
     * Calla con "...", "!!!", risas y saludos: empiezan con un prefijo por casualidad.
     * Respeta lo mismo que un comando normal: modo del bot, horario, límite por usuario y un solo bot por mensaje.
     */
    #sugerir(sesionId: string, sock: EnvioMinimo, chat: string, msg: MensajeEntrante, texto: string, prefijo: string, nombre: string, cfg: ConfigSesion): void {
        if (!nombre || /\s/.test(texto[prefijo.length] ?? ' ')) return; // "# hola" o "#" solo: no es un comando
        const esGrupo = chat.endsWith('@g.us');
        const alt = esGrupo ? msg.key.participantAlt : msg.key.remoteJidAlt;
        const remitente = this.#pnYa((esGrupo ? msg.key.participant : chat) ?? '', alt);
        const numero = numeroDe(remitente);
        const esOwner = this.#esOwner(remitente);
        if (esGrupo && this.#db.dato<string[]>('suboff', chat, []).includes(sesionId)) return;
        if (!esOwner) {
            const dueno = this.#esDueno(sesionId, cfg, numero);
            if (cfg.modo === 'pausa' || (cfg.esSubbot && ajuste<boolean>('subbots.pausa'))) return;
            if (cfg.modo === 'privado' && !dueno) return;
            if (cfg.modo === 'grupos' && !esGrupo) return;
            if (cfg.modo === 'chats' && esGrupo) return;
            if (esGrupo && cfg.gruposPermitidos.length && !cfg.gruposPermitidos.includes(chat)) return;
            if (!enHorario(cfg.horaInicio, cfg.horaFin)) return;
            if (!esGrupo && !this.#privado) return;
        }
        const usables = new Set<string>();
        for (const [n, f] of this.#plugins.nombres()) {
            if (f.permiso === 'owner' && !esOwner) continue;
            if (!esOwner && cfg.comandosOff.includes(f.id)) continue;
            if (!this.#plugins.disponible(f.id).ok) continue;
            usables.add(n);
        }
        const ids = new Set<string>(); // "stiker" y "sticker" son el mismo comando: se sugiere una vez
        const objeto = usables.has('comprar') ? objetoTienda(nombre) : undefined;
        const opciones = objeto ? [] : sugerirComando(nombre, usables).filter((o) => { const id = this.#plugins.buscar(o)?.id ?? o; return !ids.has(id) && !!ids.add(id); });
        if (!objeto && !opciones.length && !pareceComando(nombre)) return;

        const clave = `s|${chat}|${msg.key.id ?? ''}`;
        if (this.#vistos.has(clave)) return; // otro bot del grupo ya lo atendió
        this.#vistos.set(clave, true);
        if (!esOwner && !this.#dentroDelLimite(remitente)) { this.#stats.limitados++; return; }
        const usuario = this.#db.usuario(remitente);
        if (usuario && !usuario.activo && !esOwner) return;
        const grupo = esGrupo ? this.#db.grupo(chat) : undefined;
        if (grupo && !grupo.activo && !esOwner) return;

        const escrito = nombre.length > 25 ? nombre.slice(0, 25) + '…' : nombre;
        const lista = opciones.map((o) => `*${prefijo}${o}*`);
        const cual = lista.length <= 1 ? lista[0] : `${lista.slice(0, -1).join(', ')} o ${lista.at(-1)}`;
        const t = objeto
            ? `${objeto.emoji} *${objeto.nombre}* es un objeto de la tienda, no un comando.\n🛒 Para comprarlo escribe *${prefijo}comprar ${objeto.nombre}*`
            : `🤔 *${prefijo}${escrito}* no existe.\n${cual ? `✨ ¿Quisiste decir ${cual}?\n` : ''}📜 Escribe *${prefijo}menu* para ver todos.`;
        void sock.sendMessage(chat, { text: this.#vestir(t) }, { quoted: msg }).catch(() => {});
    }

    /** #guardaraudio: si alguien escribe exactamente una palabra guardada en el grupo, se manda esa nota de voz. */
    #probarDisparador(sock: EnvioMinimo, chat: string, msg: MensajeEntrante, texto: string): void {
        if (!chat.endsWith('@g.us') || texto.length > 40) return;
        let palabras = this.#disparadores.get(chat);
        if (!palabras) { palabras = this.#db.dato<string[]>('audiosIdx', chat, []); this.#disparadores.set(chat, palabras); }
        const p = texto.toLowerCase().trim();
        if (!palabras.includes(p)) return;
        const clave = `d|${chat}|${msg.key.id ?? ''}`;
        if (this.#vistos.has(clave)) return;
        this.#vistos.set(clave, true);
        const b64 = this.#db.dato<string>('audio', chat + '|' + p, '');
        if (!b64) return;
        void sock.sendMessage(chat, { audio: Buffer.from(b64, 'base64'), mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: msg }).catch(() => {});
    }

    /** Respuesta sin prefijo: solo se mira si en ese chat hay un juego esperando. */
    /** ¿Es Owner? Los fijos (NEXUS_OWNERS) y los que se eligieron en la app. */
    #esOwner(jid: string): boolean {
        const j = base(jid);
        return (j.endsWith('@s.whatsapp.net') && this.#o.owners.includes(numeroDe(j))) || this.#ownersExtra.has(j);
    }

    /** El número real detrás de un LID, si ya se conoce; si no, el mismo LID. */
    numeroReal(jid: string): string { return this.#pnYa(jid); }

    /** ¿El bot principal está en este grupo? (su última sincronización, en caché 30 s). */
    #principalEnGrupo(chat: string): boolean {
        const ahora = Date.now();
        if (ahora > this.#gruposDelPrincipal.hasta) {
            const lista = this.#db.dato<{ jid: string }[]>('gruposbot', 'principal', []);
            this.#gruposDelPrincipal = { set: new Set(lista.map((g) => g.jid)), hasta: ahora + 30_000 };
        }
        return this.#gruposDelPrincipal.set.has(chat);
    }

    /** Vuelve a leer quiénes son Owner (al arrancar y cuando cambia en la app). */
    recargarOwners(): void {
        this.#ownersExtra = new Set(this.#db.ownersElegidos().filter((u) => u.activo).map((u) => u.jid));
        this.#lidOwner.clear();
        for (const [lid, pn] of Object.entries(this.#db.dato<Record<string, string>>('identidad', 'owners', {}))) if (this.#esOwner(pn)) this.#lidOwner.set(lid, pn);
    }

    #vestir(texto: string, ficha?: FichaPlugin): string {
        // #hidetag lleva las palabras del admin tal cual.
        if (ficha?.id === 'admin.hidetag' || !ajuste<boolean>('general.decorado')) return texto;
        return decorar(texto, ficha?.categoria ?? '', String(ajuste('menu.pie')));
    }

    /** Igual, para fotos y videos con texto. El código de sub-bot va solo, para poder copiarlo. */
    #vestirContenido(c: Record<string, unknown>, ficha: FichaPlugin): Record<string, unknown> {
        if (ficha.id === 'subbot.code') return c;
        if (typeof c.caption === 'string') return { ...c, caption: this.#vestir(c.caption, ficha) };
        if (typeof c.text === 'string') return { ...c, text: this.#vestir(c.text, ficha) };
        return c;
    }

    /** ¿Hay un juego (u otro comando que no sea el menú) esperando respuesta en este chat? */
    #hayEscuchas(chat: string): boolean {
        for (const [k, e] of this.#escuchas.get(chat) ?? []) if (k !== 'menu' && e.hasta >= Date.now()) return true;
        return false;
    }

    #probarEscuchas(sock: EnvioMinimo, chat: string, msg: MensajeEntrante, texto: string, siNadie?: () => void): void {
        const m = this.#escuchas.get(chat);
        if (!m) return;
        const ahora = Date.now();
        for (const [k, e] of m) if (e.hasta < ahora) m.delete(k);
        if (!m.size) { this.#escuchas.delete(chat); return; }
        const clave = `r|${chat}|${msg.key.id ?? ''}`;
        if (this.#vistos.has(clave)) return; // otro bot del grupo ya la tomó
        this.#vistos.set(clave, true);
        // La misma cuenta que en los comandos: así el premio de un juego llega a donde se ve en #balance.
        const enGrupo = chat.endsWith('@g.us');
        const remitente = this.#pnYa((enGrupo ? msg.key.participant : chat) ?? '', enGrupo ? msg.key.participantAlt : msg.key.remoteJidAlt);
        if (!this.#dentroDelLimite(remitente)) return;
        const ci = contexto(msg.message);
        const r: Respuesta = {
            texto: texto.slice(0, 200), remitente, nombre: msg.pushName ?? '', citadoId: ci?.stanzaId ? String(ci.stanzaId) : null,
            menciones: ((ci?.mentionedJid ?? []) as string[]).map((j) => this.#pnYa(j)),
            responder: async (t, menciones = []) => { await sock.sendMessage(chat, { text: t, mentions: menciones }, { quoted: msg }); },
            enviar: async (c) => { await sock.sendMessage(chat, c, { quoted: msg }); },
        };
        const escuchas = [...m.values()];
        const cadena = this.#cadenas.get(chat) ?? { cola: Promise.resolve(), n: 0 };
        if (cadena.n >= this.#o.maxPorChat) return;
        cadena.n++;
        this.#cadenas.set(chat, cadena);
        cadena.cola = cadena.cola.then(() => this.#plan.encolar({
            prioridad: 2, nombre: 'respuesta', timeoutMs: 15_000,
            ejecutar: async () => {
                for (const e of escuchas) {
                    const suya: Respuesta = {
                        ...r,
                        responder: async (t, menciones = []) => { await r.responder(this.#vestir(t, e.ficha), menciones); },
                        enviar: async (c) => { await r.enviar(this.#vestirContenido(c, e.ficha)); },
                    };
                    if (await e.fn(suya)) return;
                }
                siNadie?.();
            },
        })).catch((e: unknown) => { this.#log.warn({ err: (e as Error).message }, 'falló una respuesta de juego'); })
            .finally(() => { if (--cadena.n === 0 && this.#cadenas.get(chat) === cadena) this.#cadenas.delete(chat); });
    }

    async #participantes(sock: EnvioMinimo, chat: string): Promise<string[]> {
        if (!chat.endsWith('@g.us') || !sock.groupMetadata) return [];
        const c = this.#miembros.get(chat);
        if (c) return c;
        try {
            const ids = (await sock.groupMetadata(chat)).participants.map((p) => p.id);
            this.#miembros.set(chat, ids);
            return ids;
        } catch { return []; }
    }

    #privado = true;
    #cfgSesiones = new Map<string, ConfigSesion>();

    /**
     * Configuración de un bot (principal o sub-bot): modo, prefijo propio y comandos apagados.
     * Los comandos apagados "para todos los sub-bots" se suman a los propios. En RAM; la app la invalida al cambiarla.
     */
    configSesion(id: string): ConfigSesion {
        const c = this.#cfgSesiones.get(id);
        if (c) return c;
        const propia = this.#db.dato<Partial<ConfigSesion>>('cfgsesion', id, {});
        const sesion = this.#db.sesion(id);
        const global = sesion?.tipo === 'subbot' ? this.#db.dato<string[]>('cfgsesion', '*subbots', []) : [];
        const r: ConfigSesion = {
            modo: propia.modo ?? 'publico',
            prefijo: propia.prefijo ?? '',
            nombre: propia.nombre ?? '',
            comandosOff: [...new Set([...(propia.comandosOff ?? []), ...global])],
            gruposPermitidos: propia.gruposPermitidos ?? [],
            soloAdmins: propia.soloAdmins ?? false,
            horaInicio: propia.horaInicio ?? 0,
            horaFin: propia.horaFin ?? 0,
            autoLeer: propia.autoLeer ?? false,
            antiLlamadas: propia.antiLlamadas ?? false,
            dueno: sesion?.dueno ?? '',
            esSubbot: sesion?.tipo === 'subbot',
        };
        if (this.#cfgSesiones.size > 20_000) this.#cfgSesiones.clear();
        this.#cfgSesiones.set(id, r);
        return r;
    }

    /** El dueño pudo quedar guardado con su LID; quien vinculó el sub-bot también se reconoce por el número del bot. */
    #esDueno(id: string, cfg: ConfigSesion, numero: string): boolean {
        if (!numero) return false;
        return (!!cfg.dueno && numero === numeroDe(cfg.dueno)) || (cfg.esSubbot && numero === this.#db.sesion(id)?.numero);
    }

    olvidarConfigSesion(id?: string): void { if (id) this.#cfgSesiones.delete(id); else this.#cfgSesiones.clear(); }


    /** Ajustes que el Owner cambia desde la app (se aplican al instante). */
    fijarAjustes(a: { prefijos: string[]; maxPorUsuario: number; privado: boolean }): void {
        this.#o.prefijos = a.prefijos;
        this.#o.maxPorUsuario = a.maxPorUsuario;
        this.#privado = a.privado;
    }

    #dentroDelLimite(remitente: string): boolean {
        const ahora = Date.now();
        const usos = (this.#usoUsuario.get(remitente) ?? []).filter((t) => ahora - t < 10_000);
        if (usos.length >= this.#o.maxPorUsuario) return false;
        usos.push(ahora);
        this.#usoUsuario.set(remitente, usos);
        return true;
    }

    /** LID -> número, dicho por WhatsApp: se recuerda y las dos cuentas de esa persona quedan en una. */
    #aprender(lid: string, pn: string): void { this.#aprenderVarios([[lid, pn]]); }

    #aprenderVarios(todas: [lid: string, pn: string][]): void {
        const nuevas = todas.filter(([lid, pn]) => this.#lidPn.get(lid) !== pn);
        if (!nuevas.length) return;
        for (const [lid, pn] of nuevas) this.#lidPn.set(lid, pn);
        try {
            const n = this.#db.unirIdentidades(nuevas.map(([lid, pn]) => [lid + '@lid', pn]));
            if (n) this.#log.info({ cuentas: n }, 'cuentas con número oculto unidas a su número');
        } catch (e) {
            for (const [lid] of nuevas) this.#lidPn.delete(lid); // se reintenta con el próximo mensaje
            this.#log.error({ err: (e as Error).message }, 'no pude unir las cuentas de una persona');
        }
        if (nuevas.some(([lid]) => this.#ownersExtra.has(lid + '@lid'))) this.recargarOwners(); // se eligió con su LID
        let owner = false;
        for (const [lid, pn] of nuevas) if (this.#esOwner(pn) && this.#lidOwner.get(lid) !== pn) { this.#lidOwner.set(lid, pn); owner = true; }
        if (owner) try { this.#db.guardarDato('identidad', 'owners', Object.fromEntries(this.#lidOwner)); } catch { /* sigue en memoria */ }
    }

    /** Busca en lo que esta sesión ya sabe el número real de las cuentas que siguen ocultas. No pregunta nada a WhatsApp. */
    async unirOcultos(sock: EnvioMinimo, grupos: { participants?: unknown[] }[] = []): Promise<void> {
        const faltan = new Set(this.#db.ocultos());
        if (!faltan.size) return;
        const halladas = new Map<string, string>();
        for (const g of grupos) for (const p of (g.participants ?? []) as { id?: string; lid?: string; phoneNumber?: string }[]) {
            const lid = [p.id, p.lid].find((j) => j?.endsWith('@lid')), pn = [p.phoneNumber, p.id].find((j) => j?.endsWith('@s.whatsapp.net'));
            if (lid && pn && faltan.has(base(lid))) halladas.set(base(lid), base(pn));
        }
        const mapa = (sock as unknown as FuenteTelefono).signalRepository?.lidMapping;
        for (const lid of faltan) {
            if (halladas.has(lid)) continue;
            const pn = await mapa?.getPNForLID?.(lid).catch(() => null);
            if (pn?.endsWith('@s.whatsapp.net')) halladas.set(lid, base(pn));
        }
        this.#aprenderVarios([...halladas].map(([lid, pn]) => [numeroDe(lid), pn]));
    }

    /** El número de un LID que ya se conoce, en memoria o guardado. */
    #conocido(lid: string): string | undefined {
        const ya = this.#lidPn.get(lid) ?? this.#lidOwner.get(lid);
        if (ya) return ya;
        const pn = this.#db.persona(lid + '@lid');
        if (pn.endsWith('@lid')) return undefined;
        this.#lidPn.set(lid, pn);
        return pn;
    }

    /** Versión sin espera: dato del mensaje o caché; si no, el mismo LID. */
    #pnYa(jid: string, alt?: string | null): string {
        if (!jid.endsWith('@lid')) return jid;
        const lid = jid.split(':')[0]!.split('@')[0]!;
        if (alt?.endsWith('@s.whatsapp.net')) { const j = alt.replace(/:\d+@/, '@'); this.#aprender(lid, j); return j; }
        return this.#conocido(lid) ?? jid;
    }

    /** LID -> JID telefónico. Orden: dato del propio mensaje, caché, almacén de la sesión, miembros del grupo. */
    async #pn(sock: EnvioMinimo, jid: string, grupo = '', alt?: string | null): Promise<string> {
        if (!jid.endsWith('@lid')) return jid;
        const lid = jid.split(':')[0]!.split('@')[0]!;
        if (alt?.endsWith('@s.whatsapp.net')) { const j = alt.replace(/:\d+@/, '@'); this.#aprender(lid, j); return j; }
        const ya = this.#conocido(lid);
        if (ya) return ya;
        const f = sock as unknown as FuenteTelefono;
        try {
            const pn = await f.signalRepository?.lidMapping?.getPNForLID?.(lid + '@lid');
            if (pn && pn.includes('@s.whatsapp.net')) { const j = pn.replace(/:\d+@/, '@'); this.#aprender(lid, j); return j; }
        } catch { /* sin almacén */ }
        if (grupo) { await this.#miembrosDe(sock, grupo); const j = this.#conocido(lid); if (j) return j; }
        return jid;
    }

    /**
     * Pregunta a WhatsApp el LID de cada Owner que falte y lo guarda. Se llama al conectar un bot: así se le reconoce
     * aunque escriba con el número oculto y ese grupo no lo revele.
     */
    async reconocerOwners(sock: EnvioMinimo): Promise<void> {
        const mapa = (sock as unknown as { signalRepository?: { lidMapping?: { getLIDForPN?(pn: string): Promise<string | null | undefined> } } }).signalRepository?.lidMapping;
        if (!mapa?.getLIDForPN || this.#buscandoOwners) return;
        this.#buscandoOwners = true;
        try {
            const conocidos = new Set([...this.#lidOwner.values()].map(numeroDe));
            const numeros = [...this.#o.owners, ...[...this.#ownersExtra].filter((j) => j.endsWith('@s.whatsapp.net')).map(numeroDe)];
            for (const o of numeros) {
                if (conocidos.has(o)) continue;
                const lid = await mapa.getLIDForPN(o + '@s.whatsapp.net');
                if (lid?.endsWith('@lid')) this.#aprender(numeroDe(lid), o + '@s.whatsapp.net');
            }
        } catch (e) {
            this.#log.warn({ err: (e as Error).message }, 'no pude averiguar el número oculto del Owner; se reintenta al reconectar');
        } finally { this.#buscandoOwners = false; }
    }

    /**
     * Número de quien pide #code. Orden: el propio mensaje, lo ya identificado (guardado), lo que sabe esta sesión
     * o el grupo, y lo que saben los demás bots. '' si WhatsApp no se lo dio a ninguno: nunca se adivina.
     */
    async #numeroParaCodigo(sock: EnvioMinimo, key: MensajeEntrante['key']): Promise<string> {
        const directo = telefonoSubbot(key);
        if (directo) return directo;
        const jid = (key.remoteJid?.endsWith('@g.us') ? key.participant : key.remoteJid) ?? '';
        if (!jid.endsWith('@lid')) return '';
        const lid = numeroDe(jid);
        const guardado = telefonoSubbot({ remoteJid: this.#conocido(lid) });
        if (guardado) return guardado;
        const numero = await resolverTelefonoSubbot(key, sock as unknown as FuenteTelefono)
            || telefonoSubbot({ remoteJid: await this.buscarEnBots?.(lid + '@lid').catch(() => '') });
        if (numero) this.#aprender(lid, numero + '@s.whatsapp.net');
        else this.#log.warn(await diagnosticoTelefono(key, sock as unknown as FuenteTelefono), '#code sin número: WhatsApp no lo reveló');
        return numero;
    }

    /** ¿Alguna de estas identidades es admin? null = WhatsApp no contestó (no es lo mismo que "no"). */
    async #esAdmin(sock: EnvioMinimo, grupo: string, ...quien: (string | null | undefined)[]): Promise<boolean | null> {
        const ids = quien.filter((j): j is string => !!j).map(base);
        let m = await this.#miembrosDe(sock, grupo);
        const es = () => !!m && ids.some((j) => m!.admins.has(j));
        // Si lo acaban de hacer admin, la lista guardada puede estar vieja: se vuelve a leer antes de decir que no.
        if (m && !es() && Date.now() - m.leido > 20_000) m = (await this.#miembrosDe(sock, grupo, true)) ?? m;
        return m ? es() : null;
    }

    async #miembrosDe(sock: EnvioMinimo, grupo: string, fresco = false): Promise<MiembrosGrupo | null> {
        const ya = fresco ? undefined : this.#admins.get(grupo);
        if (ya) return ya;
        if (!sock.groupMetadata) return null;
        let p = this.#leyendoAdmins.get(grupo);
        if (!p) {
            p = this.#leerMiembros(sock, grupo).finally(() => { this.#leyendoAdmins.delete(grupo); });
            this.#leyendoAdmins.set(grupo, p);
        }
        return p;
    }

    async #leerMiembros(sock: EnvioMinimo, grupo: string): Promise<MiembrosGrupo | null> {
        for (let intento = 0; ; intento++) {
            try {
                const md = await sock.groupMetadata!(grupo);
                const m: MiembrosGrupo = { leido: Date.now(), admins: new Set(), lista: [], ids: new Map() };
                const aprendidas: [string, string][] = [];
                for (const p of md.participants) {
                    // De paso se aprende LID -> número de cada miembro (sin pedir nada más a WhatsApp).
                    const lid = [p.id, p.lid].find((j) => j?.endsWith('@lid'));
                    let pn = [p.phoneNumber, p.id].find((j) => j?.endsWith('@s.whatsapp.net'));
                    if (lid && pn) aprendidas.push([numeroDe(lid), base(pn)]);
                    else if (lid) pn = this.#conocido(numeroDe(lid));
                    const todas = [p.id, lid, pn].filter((j): j is string => !!j).map(base);
                    for (const j of todas) { m.ids.set(j, p.id); if (p.admin) m.admins.add(j); }
                    if (p.admin && /@(s\.whatsapp\.net|lid)$/.test(p.id)) m.lista.push(pn ? base(pn) : p.id);
                }
                this.#aprenderVarios(aprendidas);
                this.#admins.set(grupo, m);
                return m;
            } catch (e) {
                if (intento) { this.#log.warn({ err: (e as Error).message }, 'no pude leer los miembros de un grupo'); return null; }
                await new Promise((ok) => setTimeout(ok, 700));
            }
        }
    }

    /** Si cambian los admins de un grupo, se olvida la lista guardada. */
    olvidarAdmins(grupo: string): void {
        this.#admins.delete(grupo);
    }
}
