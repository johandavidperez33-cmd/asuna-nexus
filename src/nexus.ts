import type { FuenteTelefono } from './messages/telefono-subbot.ts';
import { CLAVES_PROTECCION, claveAjuste } from './messages/proteccion.ts';
import { confirmar, cuenta, cuentaLectura, revocar } from './cliente/cuentas.ts';
// Núcleo de Asuna Nexus: une todos los módulos y reacciona a la presión de recursos.
// Se puede crear con una fábrica de sockets falsa (pruebas y laboratorio de carga) o la real de Baileys.

import { Ajustes } from './core/ajustes.ts';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Config } from './config.ts';
import { Gobernador, type NivelPresion } from './core/governor.ts';
import type { Logger } from './core/logger.ts';
import { Planificador } from './core/scheduler.ts';
import { MotorMensajes, enHorario, type Descargador, type EnvioMinimo, type MensajeEntrante } from './messages/engine.ts';
import { hacerCopiaAparte, listarCopias } from './storage/copias.ts';
import { semanaActual, cerrarTemporada } from './plugins/lib/comun.ts';
import { MotorMedia } from './media/engine.ts';
import { MotorPlugins, type Registro, type Servicios } from './plugins/runtime.ts';
import type { FabricaSocket } from './sessions/connection.ts';
import { TejidoSesiones } from './sessions/fabric.ts';
import { Almacen, type Usuario, type Sesion } from './storage/db.ts';
import type { Nucleo } from './admin/gateway.ts';

export type Perfil = 'ahorro' | 'equilibrado' | 'alto' | 'adaptativo';

const PERFILES: Record<Exclude<Perfil, 'adaptativo'>, { concurrencia: number }> = {
    ahorro: { concurrencia: 4 },
    equilibrado: { concurrencia: 16 },
    alto: { concurrencia: 64 },
};

/** Proveedor de IA según el comienzo de la clave (null si no se reconoce: se deja el elegido). */
export function proveedorPorClave(k: string): string | null {
    if (k.startsWith('sk-ant-')) return 'claude';
    if (k.startsWith('AIza')) return 'gemini';
    if (k.startsWith('gsk_')) return 'groq';
    if (k.startsWith('sk-or-')) return 'openrouter';
    if (k.startsWith('xai-')) return 'xai';
    if (k.startsWith('sk-proj-')) return 'openai';
    return null;
}

/** Proveedor de IA según el nombre del modelo (null si no se reconoce). */
export function proveedorPorModelo(m: string): string | null {
    if (m.includes('/')) return 'openrouter';
    if (m.startsWith('claude')) return 'claude';
    if (m.startsWith('gemini') || m.startsWith('gemma')) return 'gemini';
    if (/^(gpt|o\d|chatgpt)/.test(m)) return 'openai';
    if (m.startsWith('grok')) return 'xai';
    if (m.startsWith('deepseek')) return 'deepseek';
    if (/^(mistral|ministral|codestral|magistral|pixtral|open-mistral)/.test(m)) return 'mistral';
    if (/^(llama|mixtral|qwen|kimi|compound)/.test(m)) return 'groq';
    return null;
}

export class Nexus implements Nucleo {
    readonly db: Almacen;
    readonly gob: Gobernador;
    readonly plan: Planificador;
    readonly plugins: MotorPlugins;
    readonly mensajes: MotorMensajes;
    readonly sesiones: TejidoSesiones;
    readonly media: MotorMedia;
    readonly ajustes: Ajustes;
    #mediaBase: number;
    #cfg: Config;
    #log: Logger;
    #bus = new EventEmitter();
    #perfil: Perfil;
    #inicio = Date.now();
    #listo = false;
    #contadorMensajes = new Map<string, number>();
    #avisados = new Map<string, number>();
    /** grupo|jid → mensajes desde el último volcado (máx. 50.000 claves; se vuelca cada minuto). */
    #actividad = new Map<string, { n: number; ultimo: number }>();
    #relojMantenimiento: NodeJS.Timeout | undefined;
    #relojNodo: NodeJS.Timeout | undefined;
    #versionConfig = 0;
    /** Sesiones que deben traer sus grupos → desde cuándo. Una sola fila: máximo 5 por segundo a WhatsApp. */
    #porSincronizar = new Map<string, number>();
    #relojGrupos: NodeJS.Timeout | undefined;

    /** Bienvenidas ya mandadas (si hay varios bots en el grupo, saluda uno solo). */
    #saludados = new Set<string>();

    constructor(cfg: Config, fabrica: FabricaSocket, registros: Registro[], log: Logger, extra: { media?: MotorMedia; descargador?: Descargador } = {}) {
        this.#cfg = cfg;
        this.#log = log;
        this.#bus.setMaxListeners(50);
        this.db = new Almacen(cfg.dirDatos);
        this.gob = new Gobernador({
            presupuestoMB: cfg.recursos.presupuestoMB,
            reservaSistemaMB: cfg.recursos.reservaSistemaMB,
            lagAltoMs: 200,
            intervaloMs: 5_000,
            historial: 720, // 1 hora de muestras cada 5 s
        });
        this.plan = new Planificador({ concurrencia: cfg.recursos.concurrencia, limitesCola: [1_000, 5_000, 2_000, 200, 100] });
        this.plugins = new MotorPlugins(this.db, registros);
        this.ajustes = new Ajustes(this.db);
        // Arreglo al arrancar: clave de un proveedor guardada con otro proveedor elegido.
        {
            const p = proveedorPorClave(String(this.ajustes.leer('ia.clave') || ''));
            if (p && p !== this.ajustes.leer('ia.proveedor')) this.ajustes.cambiar({ 'ia.proveedor': p, 'ia.modelo': '' });
        }
        this.media = extra.media ?? new MotorMedia({ dirTemporal: cfg.dirDatos });
        this.#mediaBase = this.media.estadisticas.concurrencia;
        this.#perfil = this.db.ajuste<Perfil>('recursos.perfil', 'adaptativo');
        this.#aplicarPerfil();

        const ficha = (s: Sesion) => ({
            id: s.id, tipo: s.tipo, numero: s.numero, dueno: s.dueno, nombre: this.nombreSesion(s), estado: this.sesiones.conexion(s.id)?.estado ?? s.estado,
        });
        const servicios: Servicios = {
            estadoSistema: () => this.estadoSistema(),
            crearSubbot: (numero, dueno) => this.crearSubbot(numero, dueno),
            listarPlugins: () => this.plugins.fichas(),
            media: this.media,
            control: {
                sesiones: () => this.db.listarSesiones({ limite: 200 }).items.map(ficha),
                sesion: (id) => { const x = this.db.sesion(id); return x ? ficha(x) : null; },
                subbotsDe: (numeros) => this.db.subbotsDe(numeros).map(ficha),
                totalSubbots: () => this.db.contarSesiones().reduce((n, f) => n + (f.tipo === 'subbot' ? f.n : 0), 0),
                accionSesion: (id, accion, actor) => this.accionSesion(id, accion, actor),
                configSesion: (id, c, actor) => { const r = this.cambiarConfigSesion(id, c, actor); return r.ok ? { ok: true } : { ok: false, error: r.error }; },
                verConfig: (id) => this.verConfigSesion(id),
                grupoActivo: (jid, activo, actor) => { this.db.guardarGrupo(jid, { activo }); this.db.auditar(actor, activo ? 'grupo.activar' : 'grupo.apagar', jid); },
                gruposDeBot: (id) => this.gruposDeBot(id) ?? [],
                bloquear: (jid, activo, actor) => {
                    if (!this.db.usuario(jid)) this.db.asegurarUsuario(jid);
                    return this.cambiarUsuario(jid, { activo }, actor);
                },
                darDinero: (d, n, actor) => this.darDinero(d, n, actor),
                activarPlugin: (id, activo, actor) => this.activarPlugin(id, activo, actor),
                ajuste: (id, valor, actor) => { const r = this.cambiarAjustes({ [id]: valor }, actor); return r.ok ? { ok: true } : { ok: false, error: String((r as { error?: unknown }).error ?? 'No se pudo') }; },
            },
        };
        this.mensajes = new MotorMensajes(
            { prefijos: cfg.prefijos, owners: cfg.owners, maxPorUsuario: 8, maxPorChat: 10, maxAntiguedadS: 120 },
            this.plugins, this.plan, this.db, servicios, log.child({ modulo: 'mensajes' }));
        this.mensajes.descargador = extra.descargador;
        const aplicarAjustes = () => {
            const p = String(this.ajustes.leer('general.prefijos')).split(',').filter(Boolean);
            this.mensajes.fijarAjustes({ prefijos: p.length ? p : cfg.prefijos, maxPorUsuario: Number(this.ajustes.leer('general.limite')), privado: Boolean(this.ajustes.leer('general.privado')) });
            this.media.fijarMaxDuracion(Number(this.ajustes.leer('descargas.maxMinutos')) * 60);
            // Cookies de YouTube: a un archivo privado (solo el usuario del bot lo lee). Vacío = se borra.
            const cookies = String(this.ajustes.leer('descargas.cookies') || '');
            const ruta = path.join(cfg.dirDatos, 'yt-cookies.txt');
            try {
                if (cookies) { fs.writeFileSync(ruta, cookies.endsWith('\n') ? cookies : cookies + '\n', { mode: 0o600 }); this.media.fijarCookies(ruta); }
                else { fs.rmSync(ruta, { force: true }); this.media.fijarCookies(null); }
            } catch (e) { this.#log.error({ err: (e as Error).message }, 'no pude guardar las cookies'); }
        };
        aplicarAjustes();
        this.ajustes.alCambiar(aplicarAjustes);
        this.#versionConfig = this.db.versionConfig();
        this.mensajes.buscarEnBots = async (lid) => {
            for (const { id } of this.db.listarSesiones({ limite: 200 }).items) {
                const mapa = (this.sesiones.conexion(id)?.socket as unknown as FuenteTelefono | undefined)?.signalRepository?.lidMapping;
                const pn = await mapa?.getPNForLID?.(lid).catch(() => null);
                if (pn?.endsWith('@s.whatsapp.net')) return pn;
            }
            return '';
        };
        this.mensajes.alActividad = (g, j) => {
            const k = g + '|' + j;
            const a = this.#actividad.get(k);
            if (a) { a.n++; a.ultimo = Date.now(); } else if (this.#actividad.size < 50_000) this.#actividad.set(k, { n: 1, ultimo: Date.now() });
        };
        this.mensajes.alContar = (id) => this.#contadorMensajes.set(id, (this.#contadorMensajes.get(id) ?? 0) + 1);

        this.sesiones = new TejidoSesiones(this.db, fabrica, this.gob, log.child({ modulo: 'sesiones' }), {
            nodoId: cfg.nodoId,
            arranquesPorSegundo: cfg.recursos.arranquesPorSegundo,
            arriendoMs: 45_000, // latido cada 15 s: otro nodo retoma lo de uno caído en 1 minuto como mucho
            rol: cfg.rol,
            maxSesiones: cfg.recursos.maxSesiones,
            reconexionesPorSegundo: cfg.recursos.reconexionesPorSegundo,
            conexion: { baseMs: 2_000, maxMs: 5 * 60_000, maxFallos: 12, timeoutConexionMs: 60_000 },
        });
        this.sesiones.on('socket', (id, sock) => {
            const crudo = sock as unknown as EnvioMinimo & { ev: { on(e: string, f: (...a: any[]) => void): void } };
            // Aislamiento: un error al atender un evento de una sesión se anota y no llega a las demás ni al proceso.
            const s = crudo;
            const ev = { on: (e: string, f: (...a: any[]) => void) => crudo.ev.on(e, (...a: any[]) => {
                try { f(...a); } catch (err) { this.#log.error({ sesion: id, evento: e, err: (err as Error).message }, 'falló un evento de la sesión'); }
            }) };
            const permitido = () => {
                if (id === 'principal') return true;
                const c = cuentaLectura(this.db,id);
                if (!c) return !!this.db.db.prepare('SELECT 1 FROM subbots_previos WHERE id=?').get(id);
                const sesion = this.db.sesion(id);
                return !!sesion?.activa && sesion.numero===c.numero && sesion.dueno===c.dueno &&
                    c.fase==='activa' && !c.general?.apagado && !this.ajustes.leer('subbots.pausa') &&
                    this.sesiones.conexion(id)?.estado==='abierta' && this.sesiones.conexion(id)?.socket===sock;
            };
            ev.on('messages.upsert', (u: { type: string; messages: MensajeEntrante[] }) => {
                if (!permitido() || u.type !== 'notify') return;
                for (const m of u.messages) this.mensajes.recibir(id, s, m);
            });
            // Al conectar, trae los grupos reales (nombres y miembros) para que aparezcan en la app.
            // Sub-bots: escalonado para no pedirle a WhatsApp miles de listas a la vez.
            ev.on('connection.update', (u: { connection?: string }) => {
                if (u.connection !== 'open' || this.sesiones.conexion(id)?.socket!==sock) return;
                confirmar(this.db,id,sock.user?.id);
                void this.mensajes.reconocerOwners(sock as unknown as EnvioMinimo);
                if(!permitido()) return;
                this.#porSincronizar.set(id, Date.now() + (id === 'principal' ? 8_000 : 15_000));
            });
            // Anti-llamadas (por bot, desde la app).
            ev.on('call', (l: { id: string; from: string; status: string }[]) => {
                if (!permitido() || !this.mensajes.configSesion(id).antiLlamadas) return;
                const r = sock as unknown as { rejectCall?: (id: string, de: string) => Promise<void> };
                for (const c of l) if (c.status === 'offer') void r.rejectCall?.(c.id, c.from).catch(() => {});
            });
            // Entró a un grupo o lo sacaron: la lista de la app se actualiza sola a los pocos segundos.
            const relistar = () => { const t = Date.now() + 3_000; if ((this.#porSincronizar.get(id) ?? Infinity) > t) this.#porSincronizar.set(id, t); };
            ev.on('groups.upsert', relistar);
            ev.on('group-participants.update', (c: { action: string; participants?: (string | { id?: string; phoneNumber?: string })[] }) => {
                if (c.action !== 'add' && c.action !== 'remove') return;
                const yo = s as unknown as { user?: { id?: string; lid?: string } };
                const mios = [yo.user?.id, yo.user?.lid].filter(Boolean).map((j) => j!.replace(/:\d+@/, '@'));
                if (c.participants?.some((p) => (typeof p === 'string' ? [p] : [p.id, p.phoneNumber]).some((j) => !!j && mios.includes(j)))) relistar();
            });
            ev.on('groups.update', (l: { id?: string; subject?: string }[]) => {
                if(!permitido()) return;
                for (const g of l) if (g.id && g.subject && this.db.grupo(g.id)) this.db.guardarGrupo(g.id, { nombre: g.subject.slice(0, 100) });
            });
            ev.on('group-participants.update', (c: { id: string; action: string; participants?: (string | { id?: string; phoneNumber?: string })[] }) => {
                if(!permitido()) return;
                if (c.action === 'promote' || c.action === 'demote') this.mensajes.olvidarAdmins(c.id);
                if (c.action !== 'add' && c.action !== 'remove') return;
                if (cuenta(this.db,id)) {
                    const p=cuenta(this.db,id)?.grupos?.[c.id];
                    const cfg=this.mensajes.configSesion(id);
                    if(!p || p.apagado || this.ajustes.leer('subbots.pausa') || !['publico','grupos'].includes(cfg.modo)
                        || !enHorario(cfg.horaInicio,cfg.horaFin) || this.db.grupo(c.id)?.activo===0
                        || this.db.dato<string[]>('suboff',c.id,[]).includes(id)
                        || (cfg.gruposPermitidos.length && !cfg.gruposPermitidos.includes(c.id))) return;
                    const plantilla=c.action==='add'?p.entrada:p.salida;
                    const foto=c.action==='add'?p.fotoEntrada:p.fotoSalida;
                    if(!plantilla) return;
                    const nombres=c.participants?.map(x=>{
                        const jid=typeof x==='string'?x:x.phoneNumber??x.id??'';
                        return this.db.usuario(jid)?.nombre || jid.split('@')[0];
                    }).join(', ');
                    const text=plantilla.replaceAll('{nombre}',()=>nombres||'participante').replaceAll('{grupo}',()=>this.db.grupo(c.id)?.nombre||'grupo');
                    void s.sendMessage(c.id,foto?{image:Buffer.from(foto,'base64'),caption:text}:{text}).catch(()=>{});
                    return;
                }
                const aj = this.db.grupo(c.id)?.ajustes ?? {};
                const texto = c.action === 'add' ? aj.bienvenida : aj.despedida;
                if (!texto) return;
                const jids = (c.participants ?? []).map((p) => (typeof p === 'string' ? p : p.phoneNumber ?? p.id ?? '')).filter(Boolean);
                const clave = `bv|${c.id}|${c.action}|${jids.join(',')}`;
                if (!jids.length || this.#saludados.has(clave) || !this.db.marcarProcesado(`${clave}|${Math.floor(Date.now() / 60_000)}`)) return;
                this.#saludados.add(clave);
                setTimeout(() => this.#saludados.delete(clave), 60_000).unref();
                const nombre = this.db.grupo(c.id)?.nombre || 'el grupo';
                const base = typeof texto === 'string' ? texto : c.action === 'add'
                    ? '✦ ━━ 『 🌸 *BIENVENID@* 』 ━━ ✦\n\n> Hola {usuario} 👋\n> Ahora eres parte de *{grupo}* ✨\n\n📜 Lee las reglas del grupo\n🤖 Escribe *#menu* para ver lo que sé hacer\n\n━━━━━━━━━━━━━━━━━━━━\n> 🌹 _Que la pases increíble_'
                    : '✦ ━━ 『 🥀 *HASTA PRONTO* 』 ━━ ✦\n\n> {usuario} salió de *{grupo}* 👋\n> Las puertas quedan abiertas 🚪\n\n━━━━━━━━━━━━━━━━━━━━\n> 🌹 _Suerte en tu camino_';
                const t = base.replace(/\{grupo\}/g, nombre).replace(/\{usuario\}/g, jids.map((j) => '@' + j.split('@')[0]!.split(':')[0]).join(', '));
                void (sock as unknown as { sendMessage: (j: string, m: Record<string, unknown>) => Promise<unknown> }).sendMessage(c.id, { text: t, mentions: jids }).catch(() => {});
            });
        });
        this.sesiones.on('estado', (id, estado, motivo) => {
            if (['cerrada_sesion','reemplazada','bloqueada'].includes(estado)) revocar(this.db,id);
            this.#bus.emit('evento', 'sesion', { id, estado, motivo });
            // Desvinculado desde el teléfono: se borra apenas termina este aviso. Si falla, lo reintenta el mantenimiento.
            if (estado === 'cerrada_sesion') setImmediate(() => {
                try {
                    if (!this.sesiones.limpiarDesvinculado(id)) return;
                    this.mensajes.olvidarConfigSesion();
                    this.#bus.emit('evento', 'sesion', { id, estado, motivo: 'borrada' });
                } catch (e) { this.#log.error({ sesion: id, err: (e as Error).message }, 'no pude borrar el sub-bot desvinculado: se reintenta'); }
            });
            // Estados finales: quedan en el historial de incidentes (no se reintentan solos).
            if (['cerrada_sesion', 'bloqueada', 'reemplazada', 'cuarentena'].includes(estado)) {
                this.#incidente(estado === 'cerrada_sesion' ? 'aviso' : 'grave', `sesion.${estado}`, `${id}${motivo ? ': ' + motivo : ''}`);
            }
        });
        this.gob.on('nivel', (nivel, m) => this.#alCambiarPresion(nivel, m.rssMB));
    }

    iniciar(): void {
        this.gob.iniciar();
        this.#asegurarPrincipal();
        this.sesiones.iniciarTodas();
        try { this.sesiones.limpiarRestos(); } catch (e) { this.#log.error({ err: (e as Error).message }, 'no pude limpiar restos'); }
        this.media.limpiarTemporales().catch((e: Error) => this.#log.warn({ err: e.message }, 'no pude borrar temporales viejos'));
        this.#relojMantenimiento = setInterval(() => this.#mantenimiento(), 60_000);
        this.#relojMantenimiento.unref();
        this.#relojNodo = setInterval(() => { this.revisarNodo().catch((e: Error) => this.#log.error({ err: e.message }, 'falló la revisión entre nodos')); }, 2_000);
        this.#relojNodo.unref();
        this.#relojGrupos = setInterval(() => this.#sincronizarSiguiente(), 200);
        this.#relojGrupos.unref();
        this.#listo = true;
        this.#log.info({ nodo: this.#cfg.nodoId, perfil: this.#perfil }, 'Asuna Nexus encendido');
    }

    async apagar(): Promise<void> {
        this.#listo = false;
        clearInterval(this.#relojMantenimiento);
        clearInterval(this.#relojNodo);
        clearInterval(this.#relojGrupos);
        this.sesiones.apagar();
        this.volcarContadores();
        this.gob.detener();
        this.db.cerrar();
    }

    #asegurarPrincipal(): void {
        if (this.#cfg.rol === 'trabajador') return;
        const num = this.#cfg.numeroPrincipal;
        if (!this.db.sesion('principal')) {
            this.db.crearSesion({ id: 'principal', tipo: 'principal', numero: num, dueno: 'owner' });
        }
    }

    /** Trabajo entre procesos: configuración cambiada por otro nodo y órdenes para las sesiones de este. */
    async revisarNodo(): Promise<void> {
        const v = this.db.versionConfig();
        if (v !== this.#versionConfig) {
            this.#versionConfig = v;
            this.ajustes.recargar();
            this.plugins.recargarApagados();
            this.mensajes.olvidarConfigSesion();
            this.mensajes.recargarOwners();
        }
        for (const o of this.db.tomarOrdenes(this.#cfg.nodoId)) {
            try {
                if (o.accion === 'sincronizar') await this.sincronizarGrupos(o.actor, o.sesion);
                else if (o.accion === 'salir') await this.salirDeGrupo(o.detalle, o.actor, o.sesion);
                else await this.accionSesion(o.sesion, o.accion as 'reiniciar', o.actor);
            } catch (e) { this.#log.warn({ sesion: o.sesion, accion: o.accion, err: (e as Error).message }, 'no pude cumplir una orden de otro nodo'); }
        }
    }

    #sincronizarSiguiente(): void {
        const primero = this.#porSincronizar.entries().next().value;
        if (!primero || primero[1] > Date.now()) return;
        const id = primero[0];
        this.#porSincronizar.delete(id);
        if (this.sesiones.conexion(id)?.estado !== 'abierta') return; // al reconectar vuelve a la fila
        this.sincronizarGrupos('sistema', id).catch((e: Error) => this.#log.debug({ sesion: id, err: e.message }, 'no pude traer los grupos'));
    }

    #configCambio(): void { this.#versionConfig = this.db.subirVersionConfig(); }

    /** Si la sesión vive en otro proceso, le deja la orden a él. Devuelve false si le toca a este. */
    #delegar(id: string, accion: string, actor: string, detalle = ''): boolean {
        const nodo = this.sesiones.nodoRemoto(id);
        if (!nodo) return false;
        this.db.ordenar(nodo, id, accion, actor, detalle);
        return true;
    }

    // ── Reacción a la presión de recursos ─────────────────────────
    #alCambiarPresion(nivel: NivelPresion, rssMB: number): void {
        this.#log.warn({ nivel, rssMB: Math.round(rssMB) }, 'cambio de presión de recursos');
        this.#bus.emit('evento', 'alerta', { tipo: 'presion', nivel, rssMB: Math.round(rssMB) });
        this.#incidente(nivel === 'critica' ? 'grave' : nivel === 'alta' ? 'aviso' : 'info', 'presion', `${nivel} (RSS ${Math.round(rssMB)} MB)`);
        if (this.#perfil !== 'adaptativo') return;
        this.#aplicarPerfil();
    }

    #aplicarPerfil(): void {
        if (this.#perfil !== 'adaptativo') {
            this.plan.concurrencia = PERFILES[this.#perfil].concurrencia;
            this.plan.admiteHasta = 4;
            this.media.concurrencia = this.#perfil === 'ahorro' ? 1 : this.#mediaBase;
            return;
        }
        const nivel = this.gob.nivel;
        const base = this.#cfg.recursos.concurrencia;
        if (nivel === 'normal') {
            this.plan.concurrencia = base;
            this.plan.admiteHasta = 4;
            this.media.concurrencia = this.#mediaBase;
        } else if (nivel === 'alta') {
            // 1) menos tareas a la vez  2) sin mantenimiento  3) cachés más chicas
            this.plan.concurrencia = Math.max(2, Math.floor(base / 2));
            this.plan.admiteHasta = 3;
            this.plan.descartarDesde(4);
            this.mensajes.recortarCaches(0.5);
            this.media.concurrencia = Math.max(1, Math.floor(this.#mediaBase / 2));
        } else {
            // Crítica: solo mensajes y comandos básicos; se protegen las conexiones existentes.
            this.plan.concurrencia = Math.max(1, Math.floor(base / 4));
            this.plan.admiteHasta = 2;
            this.plan.descartarDesde(3);
            this.mensajes.recortarCaches(0.1);
            this.media.concurrencia = 1;
            this.media.liberarCache();
        }
    }

    verAjustes() { return this.ajustes.paraApp(); }

    /** Botón "Probar IA": prueba CADA IA con clave y dice cuál funciona (y el error real de las que no). */
    async probarIA(): Promise<{ ok: boolean; respuesta?: string; error?: string; proveedor: string; modelo: string; todas: { proveedor: string; modelo: string; ok: boolean; detalle: string }[] }> {
        const { preguntarA, candidatos } = await import('./plugins/lib/claude.ts');
        const lista = candidatos();
        const todas = await Promise.all(lista.map(async (c) => {
            try {
                const r = await preguntarA(c, 'Responde solo: "¡Funciono! 🌹"', 'Prueba', AbortSignal.timeout(45_000), 50);
                return { proveedor: c.proveedor, modelo: c.modelo, ok: true, detalle: r.slice(0, 80) };
            } catch (e) {
                return { proveedor: c.proveedor, modelo: c.modelo, ok: false, detalle: (e as Error).message };
            }
        }));
        const buena = todas.find((x) => x.ok);
        const p = todas[0] ?? { proveedor: String(this.ajustes.leer('ia.proveedor')), modelo: '', ok: false, detalle: 'Sin claves puestas' };
        return buena ? { ok: true, respuesta: buena.detalle, proveedor: buena.proveedor, modelo: buena.modelo, todas }
            : { ok: false, error: p.detalle, proveedor: p.proveedor, modelo: p.modelo, todas };
    }

    verConfigSesion(id: string) {
        const s = this.db.sesion(id) ?? (id === 'principal' ? { tipo: 'principal' } : null);
        if (!s) return null;
        const propia = this.db.dato<{ modo?: string; prefijo?: string; nombre?: string; comandosOff?: string[]; gruposPermitidos?: string[]; soloAdmins?: boolean; horaInicio?: number; horaFin?: number; autoLeer?: boolean; antiLlamadas?: boolean }>('cfgsesion', id, {});
        return {
            id, tipo: s.tipo,
            modo: propia.modo ?? 'publico', prefijo: propia.prefijo ?? '', nombre: propia.nombre ?? '',
            comandosOff: propia.comandosOff ?? [],
            gruposPermitidos: propia.gruposPermitidos ?? [], soloAdmins: propia.soloAdmins ?? false,
            horaInicio: propia.horaInicio ?? 0, horaFin: propia.horaFin ?? 0,
            autoLeer: propia.autoLeer ?? false, antiLlamadas: propia.antiLlamadas ?? false,
            /** Apagados para TODOS los sub-bots (se suman a los suyos). */
            comandosOffGlobal: s.tipo === 'subbot' ? this.comandosSubbots() : [],
        };
    }

    cambiarConfigSesion(id: string, c: Record<string, unknown>, actor: string): { ok: true } | { ok: false; error: string; codigo?: number } {
        if (!this.db.sesion(id) && id !== 'principal') return { ok: false, error: 'Sesión no encontrada', codigo: 404 };
        const actual = this.db.dato<Record<string, unknown>>('cfgsesion', id, {});
        const nuevo = { ...actual };
        if (c.modo !== undefined) {
            if (!['publico', 'privado', 'grupos', 'chats', 'pausa'].includes(String(c.modo))) return { ok: false, error: 'Modo inválido (publico, privado, grupos, chats, pausa)' };
            nuevo.modo = c.modo;
        }
        if (c.prefijo !== undefined) {
            const p = String(c.prefijo).trim();
            if (p.length > 3 || /\s/.test(p)) return { ok: false, error: 'El prefijo es de máximo 3 caracteres, sin espacios' };
            nuevo.prefijo = p;
        }
        if (c.nombre !== undefined) nuevo.nombre = String(c.nombre).trim().slice(0, 40);
        if (c.comandosOff !== undefined) {
            const l = this.#idsValidos(c.comandosOff);
            if (!l) return { ok: false, error: 'comandosOff debe ser una lista de comandos que existan' };
            nuevo.comandosOff = l;
        }
        for (const k of ['soloAdmins', 'autoLeer', 'antiLlamadas'] as const) {
            if (c[k] === undefined) continue;
            if (typeof c[k] !== 'boolean') return { ok: false, error: `${k} debe ser sí o no` };
            nuevo[k] = c[k];
        }
        for (const k of ['horaInicio', 'horaFin'] as const) {
            if (c[k] === undefined) continue;
            const n = Number(c[k]);
            if (!Number.isInteger(n) || n < 0 || n > 23) return { ok: false, error: 'Las horas van de 0 a 23' };
            nuevo[k] = n;
        }
        if (c.gruposPermitidos !== undefined) {
            const l = c.gruposPermitidos;
            if (!Array.isArray(l) || l.length > 500 || l.some((j) => typeof j !== 'string' || !/^[\w.-]{3,60}@g\.us$/.test(j))) return { ok: false, error: 'gruposPermitidos debe ser una lista de grupos' };
            nuevo.gruposPermitidos = [...new Set(l as string[])];
        }
        this.db.guardarDato('cfgsesion', id, nuevo);
        this.mensajes.olvidarConfigSesion(id);
        this.#configCambio();
        this.db.auditar(actor, 'sesion.config', id, Object.keys(c).join(','));
        return { ok: true };
    }

    comandosSubbots(): string[] { return this.db.dato<string[]>('cfgsesion', '*subbots', []); }

    cambiarComandosSubbots(ids: unknown, actor: string): { ok: true } | { ok: false; error: string } {
        const l = this.#idsValidos(ids);
        if (!l) return { ok: false, error: 'comandosOff debe ser una lista de comandos que existan' };
        this.db.guardarDato('cfgsesion', '*subbots', l);
        this.mensajes.olvidarConfigSesion();
        this.#configCambio();
        this.db.auditar(actor, 'subbots.comandos', String(l.length));
        return { ok: true };
    }

    #idsValidos(v: unknown): string[] | null {
        if (!Array.isArray(v) || v.length > 2_000) return null;
        const existen = new Set(this.plugins.fichas().map((f) => f.id));
        const l = [...new Set(v.map(String))];
        return l.every((x) => existen.has(x)) ? l : null;
    }

    cambiarAjustes(c: Record<string, unknown>, actor: string) {
        // Si pegan una clave y no eligieron proveedor, se reconoce por cómo empieza (AIza = Gemini, gsk_ = Groq…).
        if (typeof c['ia.clave'] === 'string' && c['ia.proveedor'] === undefined) {
            const p = proveedorPorClave(c['ia.clave'].trim());
            if (p) c = { ...c, 'ia.proveedor': p, 'ia.modelo': p === this.ajustes.leer('ia.proveedor') ? this.ajustes.leer('ia.modelo') : '' };
        }
        // Igual con el modelo: "gemini-…" va a Gemini, "gpt-…" a OpenAI, "algo/modelo" a OpenRouter…
        if (typeof c['ia.modelo'] === 'string' && c['ia.modelo'].trim() && c['ia.proveedor'] === undefined && this.ajustes.leer('ia.proveedor') !== 'personalizado') {
            const p = proveedorPorModelo(c['ia.modelo'].trim().toLowerCase());
            if (p) c = { ...c, 'ia.proveedor': p };
        }
        const r = this.ajustes.cambiar(c);
        if (r.ok) this.#configCambio();
        // En la auditoría va qué se cambió, nunca el valor de una clave.
        if (r.ok && r.ids.length) this.db.auditar(actor, 'ajustes', r.ids.join(','));
        return r;
    }

    cambiarPerfil(perfil: string, actor: string): boolean {
        if (!['ahorro', 'equilibrado', 'alto', 'adaptativo'].includes(perfil)) return false;
        this.#perfil = perfil as Perfil;
        this.db.guardarAjuste('recursos.perfil', perfil);
        this.db.auditar(actor, 'recursos.perfil', perfil);
        this.#aplicarPerfil();
        return true;
    }

    #mantenimiento(): void {
        // P4: tarea de baja prioridad; con presión alta se descarta sola.
        this.plan.encolar({
            prioridad: 4, nombre: 'mantenimiento', timeoutMs: 30_000,
            ejecutar: async () => {
                this.volcarContadores();
                this.db.limpiarAuditoria(90);
                this.db.limpiarIncidentes(30);
                this.db.limpiarProcesados(6 * 3_600_000);
                this.#vigilarPlugins();
                this.sesiones.limpiarDesvinculados();
                await this.borrarInactivos();
            },
        }).catch(() => { /* descartada por presión: se intenta en el próximo minuto */ });
        void this.copiaDiaria().catch((e: Error) => this.#log.error({ err: e.message }, 'no pude revisar las copias'));
    }

    /** Borra los sub-bots que llevan demasiados días sin activarse o sin conectarse. */
    async borrarInactivos(ahora = Date.now()): Promise<number> {
        const dias = this.ajustes.leer('subbots.diasInactivo') as number;
        let n = 0;
        for (const id of this.db.subbotsInactivos(dias, ahora)) {
            try { if (await this.accionSesion(id, 'borrar', 'inactivo')) n++; } catch (e) { this.#log.error({ sesion: id, err: (e as Error).message }, 'no pude borrar un sub-bot inactivo: se reintenta'); }
        }
        if (n) this.#incidente('info', 'subbot.inactivo', `${n} sub-bot(s) borrados por ${dias} días sin actividad`);
        return n;
    }

    #incidente(nivel: 'info' | 'aviso' | 'grave', tipo: string, detalle: string): void {
        try { this.db.incidente(nivel, tipo, detalle); } catch (e) { this.#log.error({ err: (e as Error).message }, 'no pude guardar incidente'); }
        if (nivel !== 'info') this.#bus.emit('evento', 'incidente', { nivel, tipo, detalle });
    }

    /**
     * Reglas simples (sin IA): avisa de comandos lentos o que fallan mucho, una vez por hora cada uno.
     * Lento = promedio > 5 s con 20+ usos. Falla = más del 20 % de errores con 20+ usos.
     */
    #vigilarPlugins(): void {
        const ahora = Date.now();
        for (const p of this.plugins.metricas()) {
            if (p.usos < 20) continue;
            const problema = p.msPromedio > 5_000 ? `lento (${p.msPromedio} ms de promedio)`
                : p.errores / p.usos > 0.2 ? `falla mucho (${p.errores} de ${p.usos})` : '';
            if (!problema || (this.#avisados.get(p.id) ?? 0) > ahora - 3_600_000) continue;
            this.#avisados.set(p.id, ahora);
            this.#incidente('aviso', 'plugin', `${p.id}: ${problema}`);
        }
    }

    /** Los contadores de mensajes por sesión se escriben en lote (no una escritura por mensaje). */
    volcarContadores(): void {
        if (this.#actividad.size) {
            const pendientes = [...this.#actividad];
            const lote = pendientes.map(([k, v]) => { const i = k.indexOf('|'); return { grupo: k.slice(0, i), jid: k.slice(i + 1), n: v.n, ultimo: v.ultimo }; });
            this.#actividad.clear();
            let guardado = false;
            try {
                const semana = semanaActual();
                this.db.sumarActividad(lote, semana);
                guardado = true;
                for (const g of new Set(lote.map((f) => f.grupo))) cerrarTemporada(this.db, g, semana);
            } catch (e) { this.#log.error({ err: (e as Error).message }, 'no pude guardar actividad'); }
            // Todo esto corre de corrido (sin await): nada se contó entre el vaciado y aquí. Se reintenta en el próximo minuto.
            if (!guardado) for (const [k, v] of pendientes) this.#actividad.set(k, v);
        }
        if (!this.#contadorMensajes.size) return;
        const lote = [...this.#contadorMensajes];
        this.#contadorMensajes.clear();
        try {
            this.db.transaccion(() => { for (const [id, n] of lote) this.db.actualizarSesion(id, { sumarMensajes: n }); });
        } catch (e) {
            this.#log.error({ err: (e as Error).message }, 'no pude guardar contadores');
            for (const [id, n] of lote) this.#contadorMensajes.set(id, n);
        }
    }

    // ── Servicios para plugins y API ──────────────────────────────
    estadoSistema(): Record<string, unknown> {
        const m = this.gob.historial.at(-1) ?? this.gob.medir();
        return {
            memoria: m,
            sesiones: this.sesiones.resumenEstados(),
            pendientes: this.sesiones.pendientesDeArranque,
            cola: this.plan.estadisticas(),
            uptimeS: Math.floor((Date.now() - this.#inicio) / 1000),
        };
    }

    async crearSubbot(numero: string, dueno: string): Promise<{ codigo: string; sesionId: string }> {
        const r = await this.sesiones.crearSubbot(numero, dueno);
        return { codigo: r.codigo, sesionId: r.sesion.id };
    }

    /** Pide el código para vincular una sesión que ya existe (por ejemplo, el número principal). */
    async vincular(id: string, numero: string, actor: string): Promise<{ codigo: string }> {
        const s = this.db.sesion(id);
        const limpio = numero.replace(/\D/g, '');
        if (!s) throw Object.assign(new Error('Sesión no encontrada'), { name: 'Rechazo', codigo: 'no_existe' });
        if (limpio.length < 8 || limpio.length > 15) throw Object.assign(new Error('Número inválido'), { name: 'Rechazo', codigo: 'numero_invalido' });
        if (s.tipo==='subbot' && limpio!==s.numero) throw Error('Titular incorrecto');
        this.db.auditar(actor, 'sesion.vincular', id);
        return { codigo: await this.sesiones.pedirCodigo(id, limpio) };
    }

    listo(): boolean {
        return this.#listo;
    }

    resumen(): Record<string, unknown> {
        const m = this.gob.historial.at(-1) ?? this.gob.medir();
        const porTipo: Record<string, Record<string, number>> = {};
        for (const f of this.db.contarSesiones()) (porTipo[f.tipo] ??= {})[f.estado] = f.n;
        return {
            nodo: this.#cfg.nodoId,
            nodos: this.db.nodos(),
            version: '2.0.0-alpha.1',
            uptimeS: Math.floor((Date.now() - this.#inicio) / 1000),
            usuarios: { registrados: this.db.contarUsuarios(), activos24h: this.db.contarUsuarios(Date.now() - 86_400_000) },
            sesiones: { guardadas: porTipo, enMemoria: this.sesiones.resumenEstados(), porArrancar: this.sesiones.pendientesDeArranque },
            recursos: {
                rssMB: Math.round(m.rssMB), heapMB: Math.round(m.heapUsadoMB), externaMB: Math.round(m.externaMB),
                sistemaLibreMB: Math.round(m.sistemaLibreMB), sistemaTotalMB: Math.round(m.sistemaTotalMB),
                cpu: Math.round(m.cpuPorcentaje), lagP99ms: Math.round(m.lagP99ms), presion: m.nivel,
                tendenciaHeapMBh: Math.round(this.gob.tendenciaHeapMBporHora() * 10) / 10,
            },
            mensajes: this.mensajes.estadisticas,
            cola: this.plan.estadisticas(),
            media: this.media.estadisticas,
            perfil: this.#perfil,
        };
    }

    recursos(): Record<string, unknown> {
        return {
            perfil: this.#perfil,
            perfiles: ['ahorro', 'equilibrado', 'alto', 'adaptativo'],
            concurrencia: this.plan.concurrencia,
            presupuestoMB: this.#cfg.recursos.presupuestoMB,
            arranquesPorSegundo: this.#cfg.recursos.arranquesPorSegundo,
            presion: this.gob.nivel,
            cola: this.plan.estadisticas(),
        };
    }

    /** Nombre visible: el de perfil de WhatsApp; si no hay, "Sub-bot ••1234". */
    nombreSesion(s: { id: string; tipo: string; numero?: string | null }): string {
        const perfil = this.sesiones.conexion(s.id)?.socket?.user?.name?.trim();
        if (perfil) return perfil.slice(0, 40);
        if (s.tipo === 'principal') return 'Principal';
        return s.numero ? `Sub-bot ••${s.numero.slice(-4)}` : 'Sub-bot';
    }

    listarSesiones(q: { cursor?: string | null; limite?: number; estado?: string; tipo?: string }): unknown {
        const p = this.db.listarSesiones(q);
        return { ...p, items: p.items.map((s) => ({ ...s, nombre: this.nombreSesion(s), numero: s.numero ? '•••' + s.numero.slice(-4) : '', enMemoria: this.sesiones.conexion(s.id)?.estado ?? null })) };
    }

    async accionSesion(id: string, accion: 'reiniciar' | 'detener' | 'borrar', actor: string): Promise<boolean> {
        if (!this.db.sesion(id)) return false;
        if (this.#delegar(id, accion, actor)) return true;
        if (accion === 'reiniciar') await this.sesiones.reiniciar(id, actor);
        else if (accion === 'detener') this.sesiones.detener(id, actor);
        else {
            if (id === 'principal') throw Object.assign(new Error('La sesión principal no se borra desde aquí; deténla.'), { name: 'Rechazo', codigo: 'protegida' });
            revocar(this.db,id);
            this.sesiones.borrar(id, actor);
        }
        return true;
    }

    listarUsuarios(q: { cursor?: string | null; limite?: number; buscar?: string }): unknown {
        return this.db.listarUsuarios(q);
    }

    /** Quiénes mandan en el bot: los fijos del servidor y los elegidos en la app. */
    listarOwners(): { jid: string; numero: string; nombre: string; fijo: boolean; activo: boolean }[] {
        const fijos = this.#cfg.owners.map((n) => ({ jid: `${n}@s.whatsapp.net`, numero: n, nombre: this.db.usuario(`${n}@s.whatsapp.net`)?.nombre ?? '', fijo: true, activo: true }));
        const elegidos = this.db.ownersElegidos().filter((u) => !fijos.some((f) => f.jid === u.jid))
            .map((u) => ({ jid: u.jid, numero: u.jid.endsWith('@s.whatsapp.net') ? u.jid.split('@')[0]! : '', nombre: u.nombre, fijo: false, activo: !!u.activo }));
        return [...fijos, ...elegidos];
    }

    /** Da o quita Owner a un usuario conocido (su jid) o a un número con código de país. */
    ponerOwner(destino: string, si: boolean, actor: string): { ok: true } | { ok: false; error: string; codigo?: number } {
        const d = destino.trim();
        const numero = d.includes('@') ? '' : d.replace(/[\s()+-]/g, '');
        const jid = numero ? `${numero}@s.whatsapp.net` : this.mensajes.numeroReal(d);
        if (!/^[1-9]\d{7,14}@s\.whatsapp\.net$/.test(jid) && !/^\d{5,20}@lid$/.test(jid)) return { ok: false, error: 'Número inválido: usa el código de país y solo dígitos' };
        if (this.#cfg.owners.some((n) => jid === `${n}@s.whatsapp.net`)) return si ? { ok: true } : { ok: false, error: 'El Owner principal no se puede quitar desde la app', codigo: 409 };
        const u = this.db.usuario(jid);
        if (!si && u?.rol !== 'owner') return { ok: false, error: 'Esa persona no es Owner', codigo: 404 };
        if (si && u && !u.activo) return { ok: false, error: 'Esa persona está bloqueada. Actívala primero', codigo: 409 };
        if (!u) {
            // Un LID que nunca escribió no se puede comprobar: solo se aceptan números nuevos.
            if (!numero && !jid.endsWith('@s.whatsapp.net')) return { ok: false, error: 'Usuario no encontrado', codigo: 404 };
            this.db.asegurarUsuario(jid);
        }
        this.db.actualizarUsuario(jid, { rol: si ? 'owner' : 'usuario' });
        this.db.auditar(actor, si ? 'owner.dar' : 'owner.quitar', jid);
        this.mensajes.recargarOwners();
        this.#configCambio(); // los demás procesos también se enteran
        const s = this.sesiones.conexion('principal');
        if (si && s?.estado === 'abierta' && s.socket) void this.mensajes.reconocerOwners(s.socket as unknown as EnvioMinimo);
        return { ok: true };
    }

    cambiarUsuario(jid: string, c: { rol?: string; activo?: boolean }, actor: string): boolean {
        const ok = this.db.actualizarUsuario(jid, { rol: c.rol as Usuario['rol'] | undefined, activo: c.activo });
        if (ok) this.db.auditar(actor, 'usuario.cambiar', jid, JSON.stringify(c));
        if (ok) { this.mensajes.recargarOwners(); this.#configCambio(); }
        return ok;
    }

    /** Dar (o quitar, si es negativo) dinero a un usuario desde la app. Si es un número nuevo, se crea. */
    darDinero(destino: string, cantidad: number, actor: string): { jid: string; monedas: number } | null {
        const d = destino.trim();
        const jid = this.db.persona(d.includes('@') ? d : `${d.replace(/\D/g, '')}@s.whatsapp.net`);
        if (!/^[\w.:-]{3,80}@[\w.]{3,40}$/.test(jid)) return null;
        if (!this.db.usuario(jid)) {
            if (cantidad < 0) return null;
            this.db.asegurarUsuario(jid);
        }
        // Quitar a alguien con dinero infinito: el Owner sí puede (en el juego no baja nunca)
        // (quitarle a quien tiene ∞ lo deja en $0)
        const infinito = this.db.usuario(jid)!.monedas >= Number.MAX_VALUE;
        let saldo: number | null;
        if (cantidad < 0 && infinito) { this.db.fijarMonedas(jid, 0); saldo = 0; }
        else saldo = this.db.sumarMonedas(jid, cantidad);
        if (saldo === null) return null;
        this.db.auditar(actor, 'usuario.dinero', jid, String(cantidad));
        return { jid, monedas: saldo };
    }

    listarPlugins(): unknown {
        return this.plugins.metricas();
    }

    activarPlugin(id: string, activo: boolean, actor: string): boolean {
        const ok = this.plugins.activar(id, activo);
        if (ok) this.#configCambio();
        if (ok) this.db.auditar(actor, activo ? 'plugin.activar' : 'plugin.apagar', id);
        return ok;
    }

    auditoria(limite: number): unknown {
        return this.db.ultimaAuditoria(limite);
    }

    incidentes(limite: number): unknown {
        return { items: this.db.incidentes(limite) };
    }

    listarGrupos(q: { cursor?: string | null; limite?: number }): unknown {
        return this.db.listarGrupos(q);
    }

    cambiarGrupo(jid: string, c: { activo?: boolean; code?: boolean; mas18?: boolean; proteccion?: Record<string, boolean>; comandosBloqueados?: string[] }, actor: string): boolean {
        if (!this.db.grupo(jid)) return false;
        const aj: Record<string, unknown> = {};
        if (c.code !== undefined) aj.code = c.code;
        if (c.mas18 !== undefined) aj['18'] = c.mas18;
        if (c.comandosBloqueados !== undefined) {
            const existen = new Set(this.plugins.fichas().map((f) => f.id));
            const l = [...new Set(c.comandosBloqueados.map(String))].filter((x) => existen.has(x));
            aj.comandosBloqueados = l;
            this.db.auditar(actor, 'grupo.comandos', jid, String(l.length));
        }
        for (const p of CLAVES_PROTECCION) if (c.proteccion?.[p] !== undefined) {
            aj[claveAjuste(p)] = c.proteccion[p];
            this.db.auditar(actor, `grupo.anti.${p}.${c.proteccion[p] ? 'si' : 'no'}`, jid);
        }
        this.db.guardarGrupo(jid, { activo: c.activo, ...(Object.keys(aj).length ? { ajustes: aj } : {}) });
        if (c.mas18 !== undefined) this.db.auditar(actor, c.mas18 ? 'grupo.18.si' : 'grupo.18.no', jid);
        if (c.activo !== undefined) this.db.auditar(actor, c.activo ? 'grupo.activar' : 'grupo.apagar', jid);
        if (c.code !== undefined) this.db.auditar(actor, c.code ? 'grupo.code.si' : 'grupo.code.no', jid);
        return true;
    }

    /** Trae de WhatsApp todos los grupos donde está el bot (nombre y miembros) y los guarda. */
    async sincronizarGrupos(actor: string, sesionId = 'principal'): Promise<{ grupos: number }> {
        if (this.#delegar(sesionId, 'sincronizar', actor)) return { grupos: this.gruposDeBot(sesionId)?.length ?? 0 };
        const sock = this.sesiones.conexion(sesionId)?.socket as unknown as { groupFetchAllParticipating?: () => Promise<Record<string, { id: string; subject?: string; size?: number; participants?: unknown[] }>> } | undefined;
        if (!sock?.groupFetchAllParticipating) throw new Error('El bot no está conectado');
        const todos = await sock.groupFetchAllParticipating();
        await this.mensajes.unirOcultos(sock as unknown as EnvioMinimo, Object.values(todos));
        const lista = Object.values(todos).map((g) => ({ jid: g.id, nombre: (g.subject ?? '').slice(0, 100), miembros: g.size ?? g.participants?.length ?? 0 }));
        // Cada bot guarda SUS grupos (la app los muestra por bot). El principal además llena la tabla de grupos.
        if (!this.db.sesion(sesionId)) return { grupos: 0 }; // se desvinculó mientras tanto
        this.db.guardarDato('gruposbot', sesionId, lista.slice(0, 2_000));
        if (sesionId === 'principal') {
            this.db.transaccion(() => {
                for (const g of lista) this.db.guardarGrupo(g.jid, { nombre: g.nombre, ajustes: { miembros: g.miembros } });
            });
        }
        this.db.auditar(actor, 'grupos.sincronizar', sesionId, String(Object.keys(todos).length));
        return { grupos: Object.keys(todos).length };
    }

    /** Grupos donde está un bot (los de la última sincronización). */
    gruposDeBot(sesionId: string): { jid: string; nombre: string; miembros: number }[] | null {
        if (!this.db.sesion(sesionId) && sesionId !== 'principal') return null;
        return this.db.dato('gruposbot', sesionId, []);
    }

    /** Un bot (principal o sub-bot) sale de un grupo. */
    async salirDeGrupo(jid: string, actor: string, sesionId = 'principal'): Promise<boolean> {
        if (this.#delegar(sesionId, 'salir', actor, jid)) return true;
        const sock = this.sesiones.conexion(sesionId)?.socket as unknown as { groupLeave?: (j: string) => Promise<void> } | undefined;
        if (!sock?.groupLeave) throw new Error('El bot no está conectado');
        await sock.groupLeave(jid);
        if (sesionId === 'principal') this.db.guardarGrupo(jid, { activo: false });
        this.db.guardarDato('gruposbot', sesionId, this.db.dato<{ jid: string }[]>('gruposbot', sesionId, []).filter((g) => g.jid !== jid));
        this.db.auditar(actor, 'grupo.salir', `${sesionId}:${jid}`);
        return true;
    }

    copias(): unknown {
        return { items: listarCopias(this.#cfg.dirDatos) };
    }

    #copiaEnCurso: Promise<{ carpeta: string; sesiones: number; omitidas: number }> | undefined;
    #proximaCopia = 0;

    /** Una copia al día, sola. Si falla, avisa y lo intenta otra vez en una hora. */
    async copiaDiaria(ahora = Date.now()): Promise<boolean> {
        if (this.#cfg.rol === 'trabajador' || ahora < this.#proximaCopia) return false;
        const ultima = listarCopias(this.#cfg.dirDatos)[0]?.instante ?? 0;
        if (ahora - ultima < 24 * 3_600_000) { this.#proximaCopia = ultima + 24 * 3_600_000; return false; }
        this.#proximaCopia = ahora + 3_600_000;
        try { await this.crearCopia('automatica'); this.#proximaCopia = ahora + 24 * 3_600_000; return true; }
        catch (e) { this.#incidente('aviso', 'copia', 'falló la copia automática: ' + (e as Error).message); return false; }
    }

    /** Dos peticiones a la vez comparten la misma copia. */
    crearCopia(actor: string): Promise<{ carpeta: string; sesiones: number; omitidas: number }> {
        return this.#copiaEnCurso ??= this.#copiar(actor).finally(() => { this.#copiaEnCurso = undefined; });
    }

    async #copiar(actor: string): Promise<{ carpeta: string; sesiones: number; omitidas: number }> {
        // P4: si el servidor está apurado, la copia espera (o se rechaza) en vez de quitarle recursos a los mensajes.
        const r = await this.plan.encolar({ prioridad: 4, nombre: 'copia', timeoutMs: 60 * 60_000, ejecutar: () => hacerCopiaAparte(this.#cfg.dirDatos) });
        this.db.auditar(actor, 'copia.crear', r.carpeta.split('/').pop() ?? '');
        this.#incidente('info', 'copia', `${r.sesiones} sesiones copiadas, ${r.omitidas} sin cambios`);
        return r;
    }

    revocadosAntes(): number {
        return this.db.ajuste<number>('tokens.revocadosAntes', 0);
    }

    revocarTodo(actor: string): void {
        this.db.guardarAjuste('tokens.revocadosAntes', Math.floor(Date.now() / 1000) + 1);
        this.db.revocarDispositivos();
        this.db.auditar(actor, 'tokens.revocar');
    }

    // Dispositivos (app Android): token de renovación de 30 días, rotado en cada uso.
    nuevoDispositivo(nombre: string): { id: string; renovacion: string } {
        const id = 'dv-' + crypto.randomBytes(6).toString('hex');
        const renovacion = crypto.randomBytes(32).toString('base64url');
        this.db.crearDispositivo(id, nombre, crypto.createHash('sha256').update(renovacion).digest('hex'), 30 * 86_400_000);
        this.db.auditar('panel:owner', 'dispositivo.nuevo', id, nombre.slice(0, 60));
        return { id, renovacion };
    }

    renovarDispositivo(renovacion: string): { id: string; nombre: string; renovacion: string } | null {
        if (renovacion.length < 20 || renovacion.length > 100) return null;
        const nueva = crypto.randomBytes(32).toString('base64url');
        const h = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
        const d = this.db.rotarDispositivo(h(renovacion), h(nueva), 30 * 86_400_000);
        return d ? { id: d.id, nombre: d.nombre, renovacion: nueva } : null;
    }

    dispositivos(): unknown {
        return this.db.listarDispositivos();
    }

    revocarDispositivo(id: string, actor: string): boolean {
        const ok = this.db.revocarDispositivo(id);
        if (ok) this.db.auditar(actor, 'dispositivo.revocar', id);
        return ok;
    }

    suscribir(fn: (evento: string, datos: unknown) => void): () => void {
        this.#bus.on('evento', fn);
        const reloj = setInterval(() => fn('resumen', this.resumen()), 5_000);
        reloj.unref();
        return () => { this.#bus.off('evento', fn); clearInterval(reloj); };
    }
}
