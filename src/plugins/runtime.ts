// Motor de plugins (comandos). Cada plugin declara su ficha (identificador, versión, permisos, tiempo
// máximo, prioridad) y su código se carga SOLO la primera vez que alguien lo usa.
// Si un plugin falla muchas veces seguidas, se aparta solo (cuarentena) sin afectar a los demás.
//
// Nota de seguridad: los plugins de este repositorio son código propio y confiable. Un contexto de
// JavaScript NO es una frontera de seguridad: código de terceros tendría que correr en un proceso aparte.

import type { Almacen } from '../storage/db.ts';
import type { Prioridad } from '../core/scheduler.ts';

export type Permiso = 'todos' | 'admin' | 'owner';

export interface Contexto {
    sesionId: string;
    chat: string;
    remitente: string;
    numero: string;
    nombre: string;
    esGrupo: boolean;
    esOwner: boolean;
    esAdmin: boolean;
    comando: string;
    args: string[];
    texto: string;
    prefijo: string;
    db: Almacen;
    senal: AbortSignal;
    responder(texto: string, menciones?: string[]): Promise<void>;
    /** Envía cualquier contenido de Baileys (imagen, sticker, audio…) citando el mensaje. */
    enviar(contenido: Record<string, unknown>): Promise<void>;
    /** Imagen/video/sticker/audio del mensaje o del mensaje citado (null si no hay). Con límite de tamaño. */
    medio(): Promise<{ datos: Buffer; tipo: 'imagen' | 'video' | 'sticker' | 'audio' } | null>;
    reaccionar(emoji: string): Promise<void>;
    /** Personas mencionadas con @ en el mensaje. */
    menciones: string[];
    /** Mensaje respondido (si hay): quién lo escribió y su texto. */
    /** `crudo` es el autor tal como lo manda WhatsApp (puede ser LID): hace falta para borrar su mensaje. */
    citado: { remitente: string; crudo: string; texto: string; id: string } | null;
    /** Miembros del grupo (vacío en privado). Con caché de 5 min. */
    participantes(): Promise<string[]>;
    /** Admins del grupo (vacío en privado). */
    admins(): Promise<string[]>;
    /** Link de la foto de perfil (null si no tiene o es privada). */
    fotoPerfil(jid: string): Promise<string | null>;
    /** Últimos mensajes de texto del grupo (máx. 60, solo en RAM). */
    recientes(): { n: string; t: string }[];
    /** Manda un mensaje a otro chat (por ejemplo, una confesión del privado al grupo). */
    enviarA(jid: string, contenido: Record<string, unknown>): Promise<void>;
    /**
     * Escucha respuestas SIN prefijo en este chat (trivia, ahorcado…) durante `ms`.
     * La función devuelve true si la respuesta la "consumió". Una escucha por chat y clave.
     */
    escuchar(clave: string, ms: number, fn: (r: Respuesta) => Promise<boolean> | boolean): void;
    dejarDeEscuchar(clave: string): void;
    /** Borra los mensajes de esa persona en este grupo durante `ms` (el bot debe ser admin). 0 = liberar. */
    silenciar(jid: string, ms: number): void;
    /** Acciones de admin en el grupo (el BOT debe ser admin). */
    grupo: {
        /** Devuelve el código de WhatsApp de cada persona ('200' = hecho). */
        participantes(jids: string[], accion: 'add' | 'remove' | 'promote' | 'demote'): Promise<string[]>;
        /** ¿Este bot es admin del grupo? null = no se sabe. */
        soyAdmin(): Promise<boolean | null>;
        ajuste(a: 'announcement' | 'not_announcement' | 'locked' | 'unlocked'): Promise<void>;
        nombre(t: string): Promise<void>;
        descripcion(t: string): Promise<void>;
        link(): Promise<string | null>;
        nuevoLink(): Promise<string | null>;
        salir(): Promise<void>;
        borrar(id: string, participante: string): Promise<void>;
        olvidarAdmins(): void;
    };
    /** Servicios del núcleo que algunos plugins necesitan (estado del sistema, sub-bots). */
    servicios: Servicios;
}

export interface Respuesta {
    texto: string;
    remitente: string;
    nombre: string;
    citadoId: string | null;
    menciones: string[];
    responder(texto: string, menciones?: string[]): Promise<void>;
    enviar(contenido: Record<string, unknown>): Promise<void>;
}

export interface Servicios {
    estadoSistema(): Record<string, unknown>;
    crearSubbot(numero: string, dueno: string): Promise<{ codigo: string; sesionId: string }>;
    listarPlugins(): FichaPlugin[];
    media: import('../media/engine.ts').MotorMedia;
    /** Solo para comandos de Owner y de dueños de sub-bot. */
    control: Control;
}

export interface Control {
    /** Sub-bots de una persona, por número o LID (no depende de cuántos haya en total). */
    subbotsDe(numeros: string[]): { id: string; tipo: string; numero: string; estado: string; dueno: string; nombre?: string }[];
    sesion(id: string): { id: string; tipo: string; numero: string; estado: string; dueno: string; nombre?: string } | null;
    /** Total de sub-bots guardados. */
    totalSubbots(): number;
    sesiones(): { id: string; tipo: string; numero: string; estado: string; dueno: string; nombre?: string }[];
    accionSesion(id: string, accion: 'reiniciar' | 'detener' | 'borrar', actor: string): Promise<boolean>;
    configSesion(id: string, cambios: Record<string, unknown>, actor: string): { ok: boolean; error?: string };
    verConfig(id: string): Record<string, unknown> | null;
    grupoActivo(jid: string, activo: boolean, actor: string): void;
    gruposDeBot(sesionId: string): { jid: string; nombre: string }[];
    bloquear(jid: string, activo: boolean, actor: string): boolean;
    darDinero(destino: string, cantidad: number, actor: string): { jid: string; monedas: number } | null;
    activarPlugin(id: string, activo: boolean, actor: string): boolean;
    ajuste(id: string, valor: unknown, actor: string): { ok: boolean; error?: string };
}

export interface FichaPlugin {
    id: string;
    version: string;
    nombres: string[];
    descripcion: string;
    uso: string;
    categoria: string;
    permiso: Permiso;
    soloGrupo?: boolean;
    timeoutMs: number;
    prioridad: Prioridad;
    /** Espera mínima entre usos del mismo usuario. */
    enfriamientoMs?: number;
}

export interface ModuloPlugin {
    ejecutar(ctx: Contexto): Promise<void>;
}

export interface Registro {
    ficha: FichaPlugin;
    cargar: () => Promise<ModuloPlugin>;
}

interface Estado {
    registro: Registro;
    modulo?: ModuloPlugin;
    activo: boolean;
    usos: number;
    errores: number;
    erroresSeguidos: number;
    msTotal: number;
    cuarentenaHasta: number;
}

export interface MetricasPlugin {
    nombre: string;
    categoria: string;
    descripcion: string;
    permiso: Permiso;
    id: string;
    version: string;
    activo: boolean;
    cargado: boolean;
    usos: number;
    errores: number;
    msPromedio: number;
    cuarentenaHasta: number;
}

const FALLOS_PARA_CUARENTENA = 5;
const CUARENTENA_MS = 10 * 60_000;

export class MotorPlugins {
    #porNombre = new Map<string, Estado>();
    #porId = new Map<string, Estado>();
    #db: Almacen;

    constructor(db: Almacen, registros: Registro[]) {
        this.#db = db;
        const apagados = new Set(db.ajuste<string[]>('plugins.apagados', []));
        for (const r of registros) {
            const f = r.ficha;
            if (!/^[a-z0-9.-]+$/.test(f.id)) throw new Error(`Plugin con id inválido: ${f.id}`);
            if (this.#porId.has(f.id)) throw new Error(`Plugin repetido: ${f.id}`);
            const e: Estado = { registro: r, activo: !apagados.has(f.id), usos: 0, errores: 0, erroresSeguidos: 0, msTotal: 0, cuarentenaHasta: 0 };
            this.#porId.set(f.id, e);
            for (const n of f.nombres) {
                const k = n.toLowerCase();
                if (this.#porNombre.has(k)) throw new Error(`El nombre de comando "${k}" está repetido (${f.id})`);
                this.#porNombre.set(k, e);
            }
        }
    }

    buscar(nombre: string): FichaPlugin | undefined {
        return this.#porNombre.get(nombre.toLowerCase())?.registro.ficha;
    }

    /** Todos los nombres de comando con su ficha (para sugerir el correcto cuando escriben mal uno). */
    *nombres(): IterableIterator<[string, FichaPlugin]> {
        for (const [n, e] of this.#porNombre) yield [n, e.registro.ficha];
    }

    fichas(): FichaPlugin[] {
        return [...this.#porId.values()].map((e) => e.registro.ficha);
    }

    disponible(id: string): { ok: true } | { ok: false; motivo: string } {
        const e = this.#porId.get(id);
        if (!e) return { ok: false, motivo: 'no existe' };
        if (!e.activo) return { ok: false, motivo: 'apagado' };
        if (e.cuarentenaHasta > Date.now()) return { ok: false, motivo: 'en revisión por fallos' };
        return { ok: true };
    }

    activar(id: string, activo: boolean): boolean {
        const e = this.#porId.get(id);
        if (!e) return false;
        e.activo = activo;
        if (activo) { e.cuarentenaHasta = 0; e.erroresSeguidos = 0; }
        this.#db.guardarAjuste('plugins.apagados', [...this.#porId.values()].filter((x) => !x.activo).map((x) => x.registro.ficha.id));
        return true;
    }

    /** Vuelve a leer qué comandos están apagados (otro proceso pudo cambiarlos). */
    recargarApagados(): void {
        const apagados = new Set(this.#db.ajuste<string[]>('plugins.apagados', []));
        for (const [id, e] of this.#porId) e.activo = !apagados.has(id);
    }

    /** Ejecuta el plugin (lo carga si es la primera vez) y anota métricas. Los errores se relanzan. */
    async ejecutar(id: string, ctx: Contexto): Promise<void> {
        const e = this.#porId.get(id);
        if (!e) throw new Error(`plugin ${id} no existe`);
        const t0 = performance.now();
        try {
            e.modulo ??= await e.registro.cargar();
            await e.modulo.ejecutar(ctx);
            e.erroresSeguidos = 0;
        } catch (err) {
            e.errores++;
            if (++e.erroresSeguidos >= FALLOS_PARA_CUARENTENA) e.cuarentenaHasta = Date.now() + CUARENTENA_MS;
            throw err;
        } finally {
            e.usos++;
            e.msTotal += performance.now() - t0;
        }
    }

    metricas(): MetricasPlugin[] {
        return [...this.#porId.values()].map((e) => ({
            id: e.registro.ficha.id,
            version: e.registro.ficha.version,
            nombre: e.registro.ficha.nombres[0] ?? e.registro.ficha.id,
            categoria: e.registro.ficha.categoria,
            descripcion: e.registro.ficha.descripcion,
            permiso: e.registro.ficha.permiso,
            activo: e.activo,
            cargado: !!e.modulo,
            usos: e.usos,
            errores: e.errores,
            msPromedio: e.usos ? Math.round(e.msTotal / e.usos) : 0,
            cuarentenaHasta: e.cuarentenaHasta,
        }));
    }
}
