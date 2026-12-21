// Tejido de sesiones: maneja TODAS las sesiones (bot principal y sub-bots) dentro de un proceso.
// - Cada sesión tiene un solo dueño (arriendo en la base de datos): dos servidores nunca abren la misma.
// - Los arranques pasan por una cubeta de fichas: tras un reinicio se reconectan de a pocos, no todas a la vez.
// - La admisión de sub-bots nuevos depende de la presión real de memoria, no de un número fijo.

import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CubetaFichas } from '../core/backoff.ts';
import type { Gobernador } from '../core/governor.ts';
import type { Logger } from '../core/logger.ts';
import type { Almacen, Sesion } from '../storage/db.ts';
import { ConexionSesion, ESTADOS_FINALES, type EstadoConexion, type FabricaSocket, type OpcionesConexion, type SocketMinimo } from './connection.ts';

export interface OpcionesTejido {
    nodoId: string;
    arranquesPorSegundo: number;
    arriendoMs: number;
    conexion: OpcionesConexion;
}

export class Rechazo extends Error {
    readonly codigo: string;
    constructor(codigo: string, mensaje: string) {
        super(mensaje);
        this.name = 'Rechazo';
        this.codigo = codigo;
    }
}

export class TejidoSesiones extends EventEmitter<{
    socket: [string, SocketMinimo];
    estado: [string, EstadoConexion, string];
}> {
    #conexiones = new Map<string, ConexionSesion>();
    #pendientes: string[] = [];
    #enCola = new Set<string>();
    #cubeta: CubetaFichas;
    #relojArranque: NodeJS.Timeout | undefined;
    #relojArriendo: NodeJS.Timeout | undefined;
    #db: Almacen;
    #fabrica: FabricaSocket;
    #gob: Gobernador;
    #log: Logger;
    #o: OpcionesTejido;
    #apagando = false;

    constructor(db: Almacen, fabrica: FabricaSocket, gob: Gobernador, log: Logger, o: OpcionesTejido) {
        super();
        this.#db = db;
        this.#fabrica = fabrica;
        this.#gob = gob;
        this.#log = log;
        this.#o = o;
        this.#cubeta = new CubetaFichas(Math.max(1, o.arranquesPorSegundo), o.arranquesPorSegundo);
    }

    get total(): number {
        return this.#conexiones.size;
    }

    get pendientesDeArranque(): number {
        return this.#pendientes.length;
    }

    conexion(id: string): ConexionSesion | undefined {
        return this.#conexiones.get(id);
    }

    resumenEstados(): Record<string, number> {
        const r: Record<string, number> = {};
        for (const c of this.#conexiones.values()) r[c.estado] = (r[c.estado] ?? 0) + 1;
        return r;
    }

    /** Pone en cola todas las sesiones activas guardadas. Arrancan de a pocas (cubeta de fichas). */
    iniciarTodas(): void {
        for (const s of this.#db.sesionesActivas()) this.#encolar(s.id);
        this.#relojArriendo = setInterval(() => this.#renovarArriendos(), Math.floor(this.#o.arriendoMs / 3));
        this.#relojArriendo.unref();
    }

    #encolar(id: string): void {
        if (this.#enCola.has(id)) return;
        this.#enCola.add(id);
        this.#pendientes.push(id);
        this.#programarArranque();
    }

    #programarArranque(): void {
        if (this.#relojArranque || this.#apagando) return;
        const espera = this.#cubeta.esperaMs();
        this.#relojArranque = setTimeout(() => {
            this.#relojArranque = undefined;
            this.#arrancarSiguientes();
        }, espera);
        this.#relojArranque.unref();
    }

    #arrancarSiguientes(): void {
        while (this.#pendientes.length && !this.#apagando) {
            // Con presión crítica no se arranca nada nuevo: se protegen las sesiones que ya están abiertas.
            if (this.#gob.nivel === 'critica') {
                this.#log.warn({ pendientes: this.#pendientes.length }, 'presión crítica: arranques en pausa');
                this.#relojArranque = setTimeout(() => { this.#relojArranque = undefined; this.#arrancarSiguientes(); }, 5000);
                this.#relojArranque.unref();
                return;
            }
            if (!this.#cubeta.tomar()) break;
            const id = this.#pendientes.shift()!;
            this.#enCola.delete(id);
            void this.#arrancar(id);
        }
        if (this.#pendientes.length) this.#programarArranque();
    }

    async #arrancar(id: string, vincular = false): Promise<void> {
        const s = this.#db.sesion(id);
        if (!s || !s.activa) return;
        if (s.tipo === 'subbot' && s.estado === 'cerrada_sesion' && !vincular) return;
        if (!this.#db.tomarArriendo(id, this.#o.nodoId, this.#o.arriendoMs)) {
            this.#log.info({ sesion: id }, 'otra instancia tiene esta sesión: no la abro');
            return;
        }
        let c = this.#conexiones.get(id);
        // Solo un cierre confirmado por WhatsApp (401) invalida estas credenciales.
        if (s.tipo === 'subbot' && s.estado === 'cerrada_sesion' && (!c || c.estado === 'cerrada_sesion' || c.estado === 'detenida')) {
            try {
                const base = path.join(this.#db.dirSesiones, id + '.db');
                const archivos = ['-wal', '-shm', ''].filter(ext => fs.existsSync(base + ext));
                if (archivos.length) {
                    const respaldo = fs.mkdtempSync(base + '.revocada-');
                    for (const ext of archivos) fs.renameSync(base + ext, path.join(respaldo, 'auth.db' + ext));
                }
            } catch (error) {
                this.#db.soltarArriendo(id, this.#o.nodoId);
                throw error;
            }
        }
        if (!c) {
            c = new ConexionSesion(id, this.#fabrica, this.#o.conexion);
            c.on('estado', (a, _de, motivo) => {
                this.#db.actualizarSesion(id, { estado: a, ultimo_error: c!.ultimoError, sumarReconexion: a === 'reconectando' });
                if (a === 'cerrada_sesion' || a === 'reemplazada' || a === 'bloqueada') this.#db.soltarArriendo(id, this.#o.nodoId);
                this.#log.info({ sesion: id, estado: a, motivo }, 'estado de sesión');
                this.emit('estado', id, a, motivo);
            });
            c.on('socket', (sock) => this.emit('socket', id, sock));
            this.#conexiones.set(id, c);
        }
        try {
            await c.iniciar();
        } catch (e) {
            this.#log.error({ sesion: id, err: (e as Error).message }, 'no se pudo iniciar la sesión');
        }
    }

    #renovarArriendos(): void {
        for (const [id, c] of this.#conexiones) {
            if (c.estado === 'detenida' || c.estado === 'cerrada_sesion' || c.estado === 'reemplazada' || c.estado === 'bloqueada') continue;
            if (!this.#db.tomarArriendo(id, this.#o.nodoId, this.#o.arriendoMs)) {
                // Otro nodo se quedó con ella (por ejemplo tras una migración): esta instancia la suelta.
                this.#log.warn({ sesion: id }, 'perdí el arriendo: cierro la sesión aquí');
                c.detener('arriendo perdido');
            }
        }
    }

    /** ¿Se puede aceptar un sub-bot más? Depende de la presión medida, no de un número fijo. */
    admision(): { ok: true } | { ok: false; motivo: string } {
        if (this.#apagando) return { ok: false, motivo: 'el servidor se está apagando' };
        const n = this.#gob.nivel;
        if (n === 'critica') return { ok: false, motivo: 'el servidor está al límite de memoria; intenta más tarde' };
        if (n === 'alta' && this.#pendientes.length > 0) return { ok: false, motivo: 'el servidor está ocupado reconectando sesiones; intenta en unos minutos' };
        return { ok: true };
    }

    /** Crea un sub-bot nuevo para `numero` y devuelve el código de vinculación. */
    async crearSubbot(numero: string, dueno: string, esperaCodigoMs = 75_000): Promise<{ sesion: Sesion; codigo: string }> {
        const limpio = numero.replace(/\D/g, '');
        if (limpio.length < 8 || limpio.length > 15) throw new Rechazo('numero_invalido', 'Número inválido: usa el código de país y solo dígitos.');
        const adm = this.admision();
        if (!adm.ok) throw new Rechazo('sin_capacidad', adm.motivo);
        let s = this.#db.sesionPorNumero(limpio);
        if (s && (s.tipo === 'principal' || this.#conexiones.get(s.id)?.estado === 'abierta')) throw new Rechazo('ya_vinculado', 'Ese número ya está conectado como bot.');
        if (s && (s.estado === 'bloqueada' || s.estado === 'reemplazada')) {
            throw new Rechazo('no_disponible', 'Sesión bloqueada o reemplazada. Revisa su estado en el panel.');
        }
        if (!s) s = this.#db.transaccion(() => {
            const nueva = this.#db.crearSesion({ id: 'sb-' + crypto.randomBytes(6).toString('hex'), tipo: 'subbot', numero: limpio, dueno });
            this.#db.guardarDato('cliente', nueva.id, { numero: limpio, dueno, fase: 'vinculo' });
            return nueva;
        });
        else this.#db.actualizarSesion(s.id, { activa: true });
        this.#db.auditar(dueno, 'subbot.crear', s.id, limpio.slice(0, -4).replace(/\d/g, '•') + limpio.slice(-4));
        const codigo = await this.pedirCodigo(s.id, limpio, esperaCodigoMs);
        return { sesion: this.#db.sesion(s.id)!, codigo };
    }

    /** Arranca la sesión (si hace falta) y pide el código de vinculación cuando el socket esté listo. */
    async pedirCodigo(id: string, numero: string, esperaMs = 20_000): Promise<string> {
        const anterior = this.#conexiones.get(id);
        const verificarAnterior = this.#db.sesion(id)?.estado === 'abierta';
        if (anterior?.estado === 'bloqueada' || anterior?.estado === 'reemplazada') {
            throw new Rechazo('no_disponible', 'Sesión bloqueada o reemplazada. Revisa su estado en el panel.');
        }
        if (!anterior || anterior.estado === 'detenida' || anterior.estado === 'cerrada_sesion' || anterior.estado === 'cuarentena') {
            await this.#arrancar(id, true);
        }
        const c = this.#conexiones.get(id);
        if (!c) throw new Rechazo('no_disponible', 'Otra instancia maneja esta sesión.');
        const limite = Date.now() + esperaMs;
        const esperar = async () => {
            // La conexión dispone de 60 s y puede reconectar antes de recibir el primer QR.
            await new Promise<void>((resolver) => {
                const terminar = () => {
                    clearTimeout(fin);
                    c.off('estado', mirar);
                    resolver();
                };
                const mirar = (estado: EstadoConexion) => {
                    if (estado === 'esperando_vinculo' || estado === 'abierta' || ESTADOS_FINALES.has(estado)) terminar();
                };
                const fin = setTimeout(terminar, Math.max(0, limite - Date.now()));
                c.on('estado', mirar);
                mirar(c.estado);
            });
        };
        await esperar();
        // Puede llegar el 401 mientras se comprueba una sesión guardada como abierta.
        if (verificarAnterior && this.#conexiones.get(id)?.estado === 'cerrada_sesion' && this.#db.sesion(id)?.tipo === 'subbot' && Date.now() < limite && !this.#apagando) {
            await this.#arrancar(id, true);
            await esperar();
        }
        if (c.estado === 'abierta') throw new Rechazo('ya_vinculado', 'Esta sesión ya está vinculada.');
        if (ESTADOS_FINALES.has(c.estado)) throw new Rechazo('no_disponible', 'La sesión se cerró antes de vincular. Revisa su estado en el panel.');
        if (c.estado !== 'esperando_vinculo') {
            this.#log.warn({ estado: c.estado, intentos: c.intentos, esperaMs }, 'vinculación sin conexión lista');
            throw new Rechazo('sin_socket', 'La conexión aún no está lista.');
        }
        const socket = c.socket;
        try {
            const codigo = await c.pedirCodigoVinculo(numero);
            // Un sub-bot anterior al registro que se vuelve a vincular también debe activarse:
            // sin esta ficha quedaría encendido solo y sin recibir el APK.
            const s = this.#db.sesion(id);
            if (s?.tipo === 'subbot' && !this.#db.dato('cliente', id, null)) {
                this.#db.guardarDato('cliente', id, { numero: s.numero, dueno: s.dueno, fase: 'vinculo' });
            }
            return codigo;
        } catch (error) {
            // El próximo intento abrirá un socket nuevo sin borrar credenciales ni cortar una reconexión.
            if (c.estado === 'esperando_vinculo' && c.socket === socket) {
                c.detener('falló la solicitud del código');
                this.#db.soltarArriendo(id, this.#o.nodoId);
            }
            throw error;
        }
    }

    async reiniciar(id: string, actor: string): Promise<void> {
        const c = this.#conexiones.get(id);
        this.#db.auditar(actor, 'sesion.reiniciar', id);
        c?.detener('reinicio pedido');
        this.#db.actualizarSesion(id, { activa: true });
        await this.#arrancar(id);
    }

    detener(id: string, actor: string): void {
        this.#db.auditar(actor, 'sesion.detener', id);
        this.#db.actualizarSesion(id, { activa: false, estado: 'detenida' });
        this.#conexiones.get(id)?.detener();
        this.#db.soltarArriendo(id, this.#o.nodoId);
    }

    /** Borra la sesión y sus credenciales del disco. El número queda desvinculado de este bot. */
    borrar(id: string, actor: string): void {
        const c = this.#conexiones.get(id);
        c?.detener('borrada');
        c?.removeAllListeners();
        this.#conexiones.delete(id);
        this.#db.auditar(actor, 'sesion.borrar', id);
        this.#db.borrarSesion(id);
        for (const sufijo of ['.db', '.db-wal', '.db-shm']) {
            fs.rmSync(path.join(this.#db.dirSesiones, id + sufijo), { force: true });
        }
        // También los respaldos de credenciales de vínculos anteriores (id.db.revocada-…, id.db.bak).
        for (const f of fs.existsSync(this.#db.dirSesiones) ? fs.readdirSync(this.#db.dirSesiones) : []) {
            if (f.startsWith(id + '.db.')) fs.rmSync(path.join(this.#db.dirSesiones, f), { recursive: true, force: true });
        }
    }

    /** Apagado ordenado: no arranca nada más, cierra todas y suelta los arriendos. */
    apagar(): void {
        this.#apagando = true;
        clearTimeout(this.#relojArranque);
        clearInterval(this.#relojArriendo);
        for (const [id, c] of this.#conexiones) {
            if (c.estado !== 'cerrada_sesion') c.detener('apagado del servidor');
            this.#db.soltarArriendo(id, this.#o.nodoId);
        }
    }
}
