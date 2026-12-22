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
    /** 'trabajador': solo sub-bots, sin bot principal ni APIs (para repartir la carga entre procesos). */
    rol?: 'completo' | 'trabajador';
    /** Máximo de sesiones en este proceso (0 = sin tope). Las demás quedan para otros nodos. */
    maxSesiones?: number;
    reconexionesPorSegundo?: number;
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
    #cabeza = 0;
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
    /** Sesiones con arriendo de este nodo (abiertas o en cola). */
    #propias = new Set<string>();
    /** Pidiendo código ahora mismo (cuántas veces a la vez). */
    #vinculando = new Map<string, number>();
    #ultimoReclamo = 0;
    #turno = 0;
    /** Cambios de estado pasajeros: se escriben juntos cada 200 ms, no uno por uno. */
    #porEscribir = new Map<string, { estado: string; ultimo_error: string; reconexiones: number }>();
    #relojEscribir: NodeJS.Timeout | undefined;

    constructor(db: Almacen, fabrica: FabricaSocket, gob: Gobernador, log: Logger, o: OpcionesTejido) {
        super();
        this.#db = db;
        this.#fabrica = fabrica;
        this.#gob = gob;
        this.#log = log;
        this.#o = o;
        this.#cubeta = new CubetaFichas(Math.max(1, o.arranquesPorSegundo), o.arranquesPorSegundo);
        const paso = 1000 / Math.max(1, o.reconexionesPorSegundo ?? 20);
        // Tras un corte general, las reconexiones salen en fila y no todas en el mismo segundo.
        o.conexion.turno ??= () => {
            const ahora = Date.now(), mio = Math.max(ahora, this.#turno);
            this.#turno = mio + paso;
            return Math.ceil(mio - ahora);
        };
    }

    get #maximo(): number { return this.#o.maxSesiones || Infinity; }
    get #rol(): 'completo' | 'trabajador' { return this.#o.rol ?? 'completo'; }

    #tomar(id: string): boolean {
        const ok = this.#db.tomarArriendo(id, this.#o.nodoId, this.#o.arriendoMs);
        if (ok) this.#propias.add(id); else this.#propias.delete(id);
        return ok;
    }

    #soltar(id: string): void {
        this.#propias.delete(id);
        this.#db.soltarArriendo(id, this.#o.nodoId);
    }

    #anotarEstado(id: string, estado: EstadoConexion, error: string): void {
        const previo = this.#porEscribir.get(id);
        const reconexiones = (previo?.reconexiones ?? 0) + (estado === 'reconectando' ? 1 : 0);
        this.#porEscribir.set(id, { estado, ultimo_error: error, reconexiones });
        // Lo definitivo se escribe ya: otras decisiones dependen de leerlo en la base.
        if (ESTADOS_FINALES.has(estado) || estado === 'esperando_vinculo') return this.volcarEstados(id);
        this.#relojEscribir ??= setTimeout(() => { this.#relojEscribir = undefined; this.volcarEstados(); }, 200);
    }

    /** Escribe los estados pendientes (de una sesión o de todas). Si la base está ocupada, quedan para el próximo intento. */
    volcarEstados(id?: string): void {
        const lote = id === undefined ? [...this.#porEscribir] : this.#porEscribir.has(id) ? [[id, this.#porEscribir.get(id)!] as const] : [];
        if (!lote.length) return;
        const escribir = () => { for (const [k, e] of lote) this.#db.actualizarSesion(k, { estado: e.estado, ultimo_error: e.ultimo_error, sumarReconexion: e.reconexiones }); };
        try {
            if (lote.length > 1) this.#db.transaccion(escribir); else escribir();
            for (const [k, e] of lote) if (this.#porEscribir.get(k) === e) this.#porEscribir.delete(k);
        } catch (e) {
            this.#log.error({ err: (e as Error).message, pendientes: this.#porEscribir.size }, 'no pude guardar estados: se reintenta');
            if (!this.#apagando) this.#relojEscribir ??= setTimeout(() => { this.#relojEscribir = undefined; this.volcarEstados(); }, 2_000);
        }
    }

    get total(): number {
        return this.#conexiones.size;
    }

    get pendientesDeArranque(): number {
        return this.#pendientes.length - this.#cabeza;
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
        this.#db.latido(this.#o.nodoId, this.#rol, this.#o.arriendoMs, 0, this.#o.maxSesiones ?? 0);
        this.#reclamar(true);
        this.#relojArriendo = setInterval(() => {
            try { this.latir(); } catch (e) { this.#log.error({ err: (e as Error).message }, 'falló el latido: se reintenta'); }
        }, Math.floor(this.#o.arriendoMs / 3));
        this.#relojArriendo.unref();
    }

    /** Toma sesiones sin nodo vivo (de otro proceso caído, o que nadie abrió) hasta el tope de este nodo. */
    #reclamar(inicial = false): void {
        this.#ultimoReclamo = Date.now();
        const cupo = this.#maximo - this.#propias.size;
        if (cupo <= 0 || this.#apagando) return;
        const ids = this.#db.reclamarSesiones(this.#o.nodoId, this.#o.arriendoMs, Math.min(cupo, 1_000_000), { inicial, principal: this.#rol === 'completo' });
        for (const id of ids) { this.#propias.add(id); this.#encolar(id); }
        if (!inicial && ids.length) this.#log.warn({ sesiones: ids.length }, 'recuperé sesiones que ningún nodo atendía');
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
        while (this.pendientesDeArranque && !this.#apagando) {
            // Con presión crítica no se arranca nada nuevo: se protegen las sesiones que ya están abiertas.
            if (this.#gob.nivel === 'critica') {
                this.#log.warn({ pendientes: this.pendientesDeArranque }, 'presión crítica: arranques en pausa');
                this.#relojArranque = setTimeout(() => { this.#relojArranque = undefined; this.#arrancarSiguientes(); }, 5000);
                this.#relojArranque.unref();
                return;
            }
            if (!this.#cubeta.tomar()) break;
            const id = this.#pendientes[this.#cabeza++]!;
            if (this.#cabeza > 1024 && this.#cabeza * 2 > this.#pendientes.length) { this.#pendientes = this.#pendientes.slice(this.#cabeza); this.#cabeza = 0; }
            this.#enCola.delete(id);
            this.#arrancar(id).catch((e: Error) => {
                // Un tropiezo de la base no deja la sesión olvidada: vuelve a la cola.
                this.#log.error({ sesion: id, err: e.message }, 'no pude arrancar la sesión: se reintenta');
                setTimeout(() => { if (!this.#apagando) this.#encolar(id); }, 5_000).unref();
            });
        }
        if (this.pendientesDeArranque) this.#programarArranque();
    }

    async #arrancar(id: string, vincular = false): Promise<void> {
        const s = this.#db.sesion(id);
        if (this.#apagando) return;
        if (!s || !s.activa || (s.tipo === 'subbot' && s.estado === 'cerrada_sesion' && !vincular)) {
            if (this.#propias.has(id)) this.#soltar(id);
            return;
        }
        if (!this.#tomar(id)) {
            this.#log.debug({ sesion: id }, 'otra instancia tiene esta sesión: no la abro');
            return;
        }
        let c = this.#conexiones.get(id);
        // Solo un cierre confirmado por WhatsApp (401) invalida estas credenciales.
        if (s.tipo === 'subbot' && s.estado === 'cerrada_sesion' && (!c || c.estado === 'cerrada_sesion' || c.estado === 'detenida')) {
            try {
                this.#borrarArchivos(id);
            } catch (error) {
                this.#soltar(id);
                throw error;
            }
        }
        if (!c) {
            c = new ConexionSesion(id, this.#fabrica, this.#o.conexion);
            c.on('estado', (a, _de, motivo) => {
                if (this.#apagando) return; // el cierre general lo escribe soltarNodo() de una vez
                // Un error de la base o de quien escucha no puede romper la máquina de estados de la conexión.
                try {
                    this.#anotarEstado(id, a, c!.ultimoError);
                    if (a === 'cerrada_sesion' || a === 'reemplazada' || a === 'bloqueada') this.#soltar(id);
                } catch (e) { this.#log.error({ sesion: id, err: (e as Error).message }, 'no pude anotar el estado'); }
                this.#log.info({ sesion: id, estado: a, motivo }, 'estado de sesión');
                try { this.emit('estado', id, a, motivo); } catch (e) { this.#log.error({ sesion: id, err: (e as Error).message }, 'falló un aviso de estado'); }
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

    /** Latido del nodo: renueva todos los arriendos con una sola fila y revisa que ninguno se haya perdido. */
    latir(): void {
        const nodo = this.#o.nodoId;
        this.#db.latido(nodo, this.#rol, this.#o.arriendoMs, this.#propias.size, this.#o.maxSesiones ?? 0);
        if (this.#db.contarArriendos(nodo) !== this.#propias.size) {
            const mias = new Set(this.#db.arriendosDe(nodo));
            for (const id of [...this.#propias]) if (!mias.has(id)) {
                // Otro nodo se quedó con ella (este estuvo congelado o fue migrada): aquí se suelta sin tocar su estado.
                this.#log.warn({ sesion: id }, 'perdí el arriendo: cierro la sesión aquí');
                this.#propias.delete(id);
                this.#olvidar(id, 'arriendo perdido');
            }
            for (const id of mias) if (!this.#propias.has(id)) this.#db.soltarArriendo(id, nodo);
        }
        this.#ceder();
        if (!this.pendientesDeArranque && (Date.now() - this.#ultimoReclamo >= this.#o.arriendoMs || this.#db.hayNodoCaido())) this.#reclamar();
    }

    /** Cierra la conexión y la quita de memoria sin cambiar lo que dice la base. */
    #olvidar(id: string, motivo: string): void {
        const c = this.#conexiones.get(id);
        this.#porEscribir.delete(id);
        if (!c) return;
        this.#conexiones.delete(id);
        c.removeAllListeners();
        c.detener(motivo);
    }

    /** Si este nodo se pasó de su tope (vinculó sub-bots nuevos), entrega los sobrantes a nodos con cupo. */
    #ceder(): void {
        let sobran = this.#propias.size - this.#maximo;
        if (sobran <= 0) return;
        const cupo = this.#db.nodos().reduce((n, x) => n + (x.vivo && x.id !== this.#o.nodoId ? (x.maximo ? Math.max(0, x.maximo - x.sesiones) : Infinity) : 0), 0);
        sobran = Math.min(sobran, cupo, 50);
        for (const [id, c] of this.#conexiones) {
            if (sobran <= 0) break;
            if (id === 'principal' || c.estado !== 'abierta' || Date.now() - c.conectadaDesde < this.#o.arriendoMs) continue;
            this.#olvidar(id, 'pasa a otro nodo');
            this.#db.actualizarSesion(id, { estado: 'reconectando' });
            this.#soltar(id);
            sobran--;
        }
    }

    /** Nodo vivo distinto de este que maneja la sesión (null = ninguno). */
    nodoRemoto(id: string): string | null {
        if (this.#propias.has(id)) return null;
        const n = this.#db.nodoDe(id);
        return n === this.#o.nodoId ? null : n;
    }

    /** ¿Está abierta, aquí o en otro nodo? */
    estaAbierta(id: string): boolean {
        if (this.conexion(id)?.estado === 'abierta') return true;
        return this.#db.sesion(id)?.estado === 'abierta' && this.nodoRemoto(id) !== null;
    }

    /** ¿Se puede aceptar un sub-bot más? Depende de la presión medida, no de un número fijo. */
    admision(): { ok: true } | { ok: false; motivo: string } {
        if (this.#apagando) return { ok: false, motivo: 'el servidor se está apagando' };
        const n = this.#gob.nivel;
        if (n === 'critica') return { ok: false, motivo: 'el servidor está al límite de memoria; intenta más tarde' };
        if (n === 'alta' && this.pendientesDeArranque > 0) return { ok: false, motivo: 'el servidor está ocupado reconectando sesiones; intenta en unos minutos' };
        return { ok: true };
    }

    /** Crea un sub-bot nuevo para `numero` y devuelve el código de vinculación. */
    async crearSubbot(numero: string, dueno: string, esperaCodigoMs = 75_000): Promise<{ sesion: Sesion; codigo: string }> {
        const limpio = numero.replace(/\D/g, '');
        if (limpio.length < 8 || limpio.length > 15) throw new Rechazo('numero_invalido', 'Número inválido: usa el código de país y solo dígitos.');
        const adm = this.admision();
        if (!adm.ok) throw new Rechazo('sin_capacidad', adm.motivo);
        let s = this.#db.sesionPorNumero(limpio);
        if (s && (s.tipo === 'principal' || this.estaAbierta(s.id))) throw new Rechazo('ya_vinculado', 'Ese número ya está conectado como bot.');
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
        this.#vinculando.set(id, (this.#vinculando.get(id) ?? 0) + 1);
        try { return await this.#pedirCodigo(id, numero, esperaMs); }
        finally {
            const n = this.#vinculando.get(id)! - 1;
            if (n) this.#vinculando.set(id, n); else this.#vinculando.delete(id);
        }
    }

    async #pedirCodigo(id: string, numero: string, esperaMs: number): Promise<string> {
        this.volcarEstados(id);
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
                this.#soltar(id);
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
        this.#soltar(id);
    }

    /** Borra la sesión y sus credenciales del disco. El número queda desvinculado de este bot. */
    borrar(id: string, actor: string): void {
        const c = this.#conexiones.get(id);
        c?.detener('borrada');
        c?.removeAllListeners();
        this.#conexiones.delete(id);
        this.#porEscribir.delete(id);
        this.#propias.delete(id);
        this.#db.auditar(actor, 'sesion.borrar', id);
        this.#db.borrarSesion(id);
        this.#borrarArchivos(id);
    }

    /**
     * Credenciales en disco, incluidos los restos de vínculos anteriores (id.db.revocada-…, id.db.bak).
     * Con miles de sesiones no se recorre la carpeta (con 100.000 congela a todos los bots 0,2 s por cada borrado):
     * se borra por nombre exacto y los restos viejos los quita limpiarRestos() al encender.
     */
    #borrarArchivos(id: string): void {
        const base = path.join(this.#db.dirSesiones, id + '.db');
        for (const fin of ['', '-wal', '-shm', '-journal', '.bak']) fs.rmSync(base + fin, { recursive: true, force: true });
        const dir = this.#db.dirSesiones;
        if (this.#conexiones.size > 2_000 || !fs.existsSync(dir)) return;
        for (const f of fs.readdirSync(dir)) {
            if (f.startsWith(id) && /^\.db[-.]/.test(f.slice(id.length))) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
        }
    }

    /** WhatsApp confirmó que el dueño desvinculó este sub-bot: no queda nada de él. Si se está volviendo a vincular, no se toca. */
    limpiarDesvinculado(id: string): boolean {
        const s = this.#db.sesion(id);
        if (this.#apagando || s?.tipo !== 'subbot' || s.estado !== 'cerrada_sesion' || this.#vinculando.has(id)) return false;
        const c = this.#conexiones.get(id);
        if ((c && !ESTADOS_FINALES.has(c.estado)) || !this.#tomar(id)) return false;
        this.borrar(id, 'desvinculado');
        this.#log.info({ sesion: id }, 'sub-bot desvinculado: borrado con todos sus archivos');
        return true;
    }

    limpiarDesvinculados(): number {
        let n = 0;
        for (const id of this.#db.desvinculados()) {
            try { if (this.limpiarDesvinculado(id)) n++; } catch (e) { this.#log.error({ sesion: id, err: (e as Error).message }, 'no pude borrar un sub-bot desvinculado: se reintenta'); }
        }
        return n;
    }

    /** Al encender: quita archivos y datos de sub-bots que ya no existen y copias de vínculos viejos. */
    limpiarRestos(): void {
        const dir = this.#db.dirSesiones;
        let archivos = 0;
        for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
            const m = /^(sb-[0-9a-f]{12})\.db(\.(revocada-|bak)|$|-(wal|shm)$)/.exec(f);
            if (!m || (!m[3] && this.#db.sesion(m[1]!))) continue;
            try { fs.rmSync(path.join(dir, f), { recursive: true, force: true }); archivos++; } catch (e) { this.#log.error({ err: (e as Error).message }, 'no pude borrar un resto'); }
        }
        const datos = this.#db.limpiarDatosHuerfanos(), sesiones = this.limpiarDesvinculados();
        if (archivos || datos || sesiones) this.#log.info({ archivos, datos, sesiones }, 'restos de sub-bots desvinculados borrados');
    }

    /** Apagado ordenado: no arranca nada más, cierra todas y suelta los arriendos. */
    apagar(): void {
        this.volcarEstados();
        this.#apagando = true;
        clearTimeout(this.#relojEscribir);
        clearTimeout(this.#relojArranque);
        clearInterval(this.#relojArriendo);
        for (const c of this.#conexiones.values()) {
            c.removeAllListeners();
            c.detener('apagado del servidor');
        }
        this.#conexiones.clear();
        this.#propias.clear();
        this.#db.soltarNodo(this.#o.nodoId);
    }
}
