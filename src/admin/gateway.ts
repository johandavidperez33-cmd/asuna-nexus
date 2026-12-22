import { CLAVES_PROTECCION } from '../messages/proteccion.ts';
import { readFileSync } from 'node:fs';
// Puerta de administración: API REST versionada (/v1) + eventos en vivo (SSE) para la app Android.
// Sin frameworks: node:http. Respuestas JSON compactas, paginación por cursor, límite de peticiones,
// tokens de corta duración, auditoría de cada acción que cambia algo e idempotencia en los POST.

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import http from 'node:http';
import { CacheLRU } from '../core/cache.ts';
import type { Logger } from '../core/logger.ts';

const DIR_WEB = new URL('../../web/', import.meta.url);
const PANEL = new Map<string, [string, Buffer]>(
    ([['index.html', 'text/html; charset=utf-8'], ['app.js', 'text/javascript; charset=utf-8'], ['estilo.css', 'text/css; charset=utf-8']] as const)
        .flatMap(([f, tipo]) => { try { return [[`/owner/${f}`, [tipo, readFileSync(new URL(f, DIR_WEB))]] as [string, [string, Buffer]]]; } catch { return []; } }),
);
import { claveCorrecta, firmarToken, verificarToken, type DatosToken } from './auth.ts';
/** Página pública para vincular un número (la API está en cliente/api.ts). */
const PUBLICAS = new Map<string, [string, Buffer]>(
    ([['/vincular', 'vincular.html', 'text/html; charset=utf-8'], ['/vincular.js', 'vincular.js', 'text/javascript; charset=utf-8'],
        ['/vincular.css', 'vincular.css', 'text/css; charset=utf-8'], ['/vincular.jpg', '../assets/banner.jpg', 'image/jpeg']] as const)
        .flatMap(([r, f, tipo]) => { try { return [[r, [tipo, readFileSync(new URL(f, DIR_WEB))]] as [string, [string, Buffer]]]; } catch { return []; } }),
);

const DIR_APP = new URL('../../app/', import.meta.url);
const APK = 'application/vnd.android.package-archive';
const APP = new Map<string, [string, string]>([
    ['/app', ['asuna-nexus-admin.apk', APK]], ['/app/asuna-nexus-admin.apk', ['asuna-nexus-admin.apk', APK]],
    ['/app/version.json', ['version.json', 'application/json; charset=utf-8']],
]);

/** Versión del código que está corriendo (commit corto), para saber si el servidor ya se actualizó. */
const VERSION = (() => {
    try {
        const raiz = new URL('../../', import.meta.url);
        const head = readFileSync(new URL('.git/HEAD', raiz), 'utf8').trim();
        if (!head.startsWith('ref: ')) return head.slice(0, 7);
        const nombre = head.slice(5);
        let ref = '';
        try { ref = readFileSync(new URL('.git/' + nombre, raiz), 'utf8').trim(); }
        catch { ref = readFileSync(new URL('.git/packed-refs', raiz), 'utf8').split('\n').find((l) => l.endsWith(' ' + nombre))?.split(' ')[0] ?? ''; }
        return ref.slice(0, 7) || 'desconocida';
    } catch { return 'desconocida'; }
})();

export interface Nucleo {
    listo(): boolean;
    resumen(): Record<string, unknown>;
    recursos(): Record<string, unknown>;
    cambiarPerfil(perfil: string, actor: string): boolean;
    verAjustes(): unknown;
    verConfigSesion(id: string): unknown;
    cambiarConfigSesion(id: string, c: Record<string, unknown>, actor: string): { ok: true } | { ok: false; error: string; codigo?: number };
    comandosSubbots(): string[];
    cambiarComandosSubbots(ids: unknown, actor: string): { ok: true } | { ok: false; error: string };
    cambiarAjustes(c: Record<string, unknown>, actor: string): { ok: true; ids: string[] } | { ok: false; error: string };
    listarSesiones(q: { cursor?: string | null; limite?: number; estado?: string; tipo?: string }): unknown;
    accionSesion(id: string, accion: 'reiniciar' | 'detener' | 'borrar', actor: string): Promise<boolean>;
    crearSubbot(numero: string, actor: string): Promise<{ codigo: string; sesionId: string }>;
    vincular(id: string, numero: string, actor: string): Promise<{ codigo: string }>;
    listarUsuarios(q: { cursor?: string | null; limite?: number; buscar?: string }): unknown;
    listarOwners(): unknown[];
    ponerOwner(destino: string, si: boolean, actor: string): { ok: true } | { ok: false; error: string; codigo?: number };
    cambiarUsuario(jid: string, c: { rol?: string; activo?: boolean }, actor: string): boolean;
    darDinero(destino: string, cantidad: number, actor: string): { jid: string; monedas: number } | null;
    listarPlugins(): unknown;
    activarPlugin(id: string, activo: boolean, actor: string): boolean;
    auditoria(limite: number): unknown;
    incidentes(limite: number): unknown;
    listarGrupos(q: { cursor?: string | null; limite?: number }): unknown;
    cambiarGrupo(jid: string, c: { activo?: boolean; code?: boolean; mas18?: boolean; proteccion?: Record<string, boolean>; comandosBloqueados?: string[] }, actor: string): boolean;
    salirDeGrupo(jid: string, actor: string, sesionId?: string): Promise<boolean>;
    gruposDeBot(sesionId: string): unknown[] | null;
    probarIA(): Promise<unknown>;
    sincronizarGrupos(actor: string, sesionId?: string): Promise<{ grupos: number }>;
    copias(): unknown;
    crearCopia(actor: string): Promise<unknown>;
    revocadosAntes(): number;
    revocarTodo(actor: string): void;
    nuevoDispositivo(nombre: string): { id: string; renovacion: string };
    renovarDispositivo(renovacion: string): { id: string; nombre: string; renovacion: string } | null;
    dispositivos(): unknown;
    revocarDispositivo(id: string, actor: string): boolean;
    suscribir(fn: (evento: string, datos: unknown) => void): () => void;
}

export interface OpcionesPuerta {
    puerto: number;
    host: string;
    claveHash: string;
    secretoTokens: string;
    tokenMinutos: number;
}

class ErrorHttp extends Error {
    readonly estado: number;
    constructor(estado: number, mensaje: string) {
        super(mensaje);
        this.estado = estado;
    }
}

const MAX_CUERPO = 16 * 1024;
const MAX_SSE = 20;

export class PuertaAdmin {
    #srv: http.Server;
    #o: OpcionesPuerta;
    #n: Nucleo;
    #log: Logger;
    #intentos = new CacheLRU<string, number[]>({ max: 10_000, ttlMs: 60_000 });
    #peticiones = new CacheLRU<string, number[]>({ max: 10_000, ttlMs: 10_000 });
    #idempotencia = new CacheLRU<string, { estado: number; cuerpo: unknown }>({ max: 2_000, ttlMs: 10 * 60_000 });
    #sse = new Set<http.ServerResponse>();

    constructor(n: Nucleo, o: OpcionesPuerta, log: Logger) {
        this.#n = n;
        this.#o = o;
        this.#log = log;
        this.#srv = http.createServer((req, res) => { void this.#atender(req, res); });
        this.#srv.headersTimeout = 10_000;
        this.#srv.requestTimeout = 15_000;
        this.#srv.keepAliveTimeout = 5_000;
        this.#srv.maxHeadersCount = 50;
    }

    escuchar(): Promise<number> {
        return new Promise((ok, no) => {
            this.#srv.once('error', no);
            this.#srv.listen(this.#o.puerto, this.#o.host, () => {
                const dir = this.#srv.address();
                ok(typeof dir === 'object' && dir ? dir.port : this.#o.puerto);
            });
        });
    }

    cerrar(): Promise<void> {
        for (const r of this.#sse) r.end();
        this.#sse.clear();
        return new Promise((ok) => { this.#srv.close(() => ok()); this.#srv.closeAllConnections(); });
    }

    async #atender(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        // Detrás de Caddy (mismo servidor) la IP real viene en X-Forwarded-For; de nadie más se cree esa cabecera.
        const directa = req.socket.remoteAddress ?? '?';
        const reenviada = String(req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim();
        const ip = (directa === '127.0.0.1' || directa === '::1' || directa === '::ffff:127.0.0.1') && reenviada ? reenviada.slice(0, 60) : directa;
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        try {
            const url = new URL(req.url ?? '/', 'http://local');
            const ruta = url.pathname.replace(/\/+$/, '') || '/';
            // Android (HttpURLConnection) no sabe mandar PATCH: lo manda como POST con esta cabecera.
            const metodo = req.method === 'POST' && req.headers['x-http-method-override'] === 'PATCH' ? 'PATCH' : (req.method ?? 'GET');

            // Panel web del Owner: tres archivos fijos, con política de seguridad estricta (solo código propio).
            const publica = metodo === 'GET' || metodo === 'HEAD' ? PUBLICAS.get(ruta === '/' ? '/vincular' : ruta) : undefined;
            if (publica || (metodo === 'GET' && (ruta === '/owner' || PANEL.has(ruta)))) {
                const [tipo, cuerpo] = publica ?? PANEL.get(ruta === '/owner' ? '/owner/index.html' : ruta)!;
                res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
                res.setHeader('X-Frame-Options', 'DENY');
                res.setHeader('Referrer-Policy', 'no-referrer');
                res.writeHead(200, { 'content-type': tipo });
                res.end(cuerpo);
                return;
            }
            if (metodo === 'GET' && ruta === '/v1/salud') return this.#json(res, 200, { ok: true, version: VERSION });
            if (metodo === 'GET' && ruta === '/v1/listo') return this.#json(res, this.#n.listo() ? 200 : 503, { listo: this.#n.listo() });

            if (!this.#dentroDelLimite(this.#peticiones, ip, 60)) throw new ErrorHttp(429, 'Demasiadas peticiones');

            // App de administrar: su versión y su APK son públicos (sin la clave no sirve de nada). Se leen del disco para
            // publicar una versión nueva sin reiniciar el bot.
            const archivoApp = metodo === 'GET' || metodo === 'HEAD' ? APP.get(ruta) : undefined;
            if (archivoApp) return await this.#archivoApp(archivoApp, metodo === 'HEAD', res);

            if (metodo === 'POST' && ruta === '/v1/sesion') {
                if (!this.#dentroDelLimite(this.#intentos, ip, 5)) throw new ErrorHttp(429, 'Demasiados intentos. Espera un minuto.');
                const cuerpo = await this.#leer(req);
                if (typeof cuerpo.clave !== 'string' || !claveCorrecta(cuerpo.clave, this.#o.claveHash)) {
                    this.#log.warn({ ip }, 'intento de entrada fallido al panel');
                    throw new ErrorHttp(401, 'Clave incorrecta');
                }
                const t = firmarToken({ sub: 'owner', rol: 'owner' }, this.#o.secretoTokens, this.#o.tokenMinutos);
                // Si viene el nombre del dispositivo (la app), también se entrega un token de renovación de larga duración.
                if (typeof cuerpo.dispositivo === 'string' && cuerpo.dispositivo.trim()) {
                    const d = this.#n.nuevoDispositivo(cuerpo.dispositivo.trim());
                    return this.#json(res, 200, { token: t.token, vence: t.exp, dispositivo: d.id, renovacion: d.renovacion });
                }
                return this.#json(res, 200, { token: t.token, vence: t.exp });
            }
            if (metodo === 'POST' && ruta === '/v1/sesion/renovar') {
                if (!this.#dentroDelLimite(this.#intentos, ip, 5)) throw new ErrorHttp(429, 'Demasiados intentos. Espera un minuto.');
                const cuerpo = await this.#leer(req);
                const d = typeof cuerpo.renovacion === 'string' ? this.#n.renovarDispositivo(cuerpo.renovacion) : null;
                if (!d) throw new ErrorHttp(401, 'Dispositivo revocado o vencido: entra otra vez con la clave');
                const t = firmarToken({ sub: 'app:' + d.id, rol: 'owner' }, this.#o.secretoTokens, this.#o.tokenMinutos);
                return this.#json(res, 200, { token: t.token, vence: t.exp, dispositivo: d.id, renovacion: d.renovacion });
            }

            const quien = this.#autenticar(req);
            const actor = `panel:${quien.sub}`;

            // POST con Idempotency-Key: si se repite (por ejemplo, el celular reenvió), se devuelve lo mismo sin repetir la acción.
            const claveIdem = metodo !== 'GET' ? req.headers['idempotency-key'] : undefined;
            if (typeof claveIdem === 'string' && claveIdem.length <= 80) {
                const previa = this.#idempotencia.get(`${quien.jti}|${claveIdem}`);
                if (previa) return this.#json(res, previa.estado, previa.cuerpo);
            }
            const responder = (estado: number, cuerpo: unknown) => {
                if (typeof claveIdem === 'string' && claveIdem.length <= 80) this.#idempotencia.set(`${quien.jti}|${claveIdem}`, { estado, cuerpo });
                this.#json(res, estado, cuerpo);
            };

            const q = url.searchParams;
            const limite = Number(q.get('limite') ?? 50) || 50;
            let m: RegExpMatchArray | null;

            if (metodo === 'GET' && ruta === '/v1/resumen') return responder(200, this.#n.resumen());
            if (metodo === 'GET' && ruta === '/v1/recursos') return responder(200, this.#n.recursos());
            if (metodo === 'PUT' && ruta === '/v1/recursos') {
                const c = await this.#leer(req);
                if (typeof c.perfil !== 'string' || !this.#n.cambiarPerfil(c.perfil, actor)) throw new ErrorHttp(400, 'Perfil inválido (ahorro, equilibrado, alto, adaptativo)');
                return responder(200, this.#n.recursos());
            }
            if (metodo === 'GET' && ruta === '/v1/ajustes') return responder(200, this.#n.verAjustes());
            if ((metodo === 'PATCH' || metodo === 'PUT') && ruta === '/v1/ajustes') {
                // Más grande solo aquí: las cookies de YouTube pueden pesar decenas de KB.
                const r = this.#n.cambiarAjustes(await this.#leer(req, 256 * 1024), actor);
                if (!r.ok) throw new ErrorHttp(400, r.error);
                return responder(200, this.#n.verAjustes());
            }
            if (metodo === 'GET' && (m = ruta.match(/^\/v1\/sesiones\/([\w-]{1,40})\/config$/))) {
                const c = this.#n.verConfigSesion(m[1]!);
                if (!c) throw new ErrorHttp(404, 'Sesión no encontrada');
                return responder(200, c);
            }
            if ((metodo === 'PATCH' || metodo === 'PUT') && (m = ruta.match(/^\/v1\/sesiones\/([\w-]{1,40})\/config$/))) {
                const r = this.#n.cambiarConfigSesion(m[1]!, await this.#leer(req), actor);
                if (!r.ok) throw new ErrorHttp(r.codigo ?? 400, r.error);
                return responder(200, this.#n.verConfigSesion(m[1]!));
            }
            if (metodo === 'GET' && (m = ruta.match(/^\/v1\/sesiones\/([\w-]{1,40})\/grupos$/))) {
                const g = this.#n.gruposDeBot(m[1]!);
                if (!g) throw new ErrorHttp(404, 'Sesión no encontrada');
                return responder(200, { items: g });
            }
            if (metodo === 'POST' && (m = ruta.match(/^\/v1\/sesiones\/([\w-]{1,40})\/grupos\/sincronizar$/))) {
                try { return responder(200, await this.#n.sincronizarGrupos(actor, m[1]!)); } catch (e) { throw new ErrorHttp(409, (e as Error).message); }
            }
            if (metodo === 'POST' && (m = ruta.match(/^\/v1\/sesiones\/([\w-]{1,40})\/grupos\/([\w.:@%-]{3,120})\/salir$/))) {
                if (req.headers['x-confirmar'] !== 'salir') throw new ErrorHttp(428, 'Falta la confirmación (cabecera X-Confirmar: salir)');
                try { await this.#n.salirDeGrupo(decodeURIComponent(m[2]!), actor, m[1]!); } catch (e) { throw new ErrorHttp(409, (e as Error).message); }
                return responder(200, { ok: true });
            }
            if (metodo === 'POST' && ruta === '/v1/ia/probar') return responder(200, await this.#n.probarIA());
            if (metodo === 'GET' && ruta === '/v1/subbots/comandos') return responder(200, { comandosOff: this.#n.comandosSubbots() });
            if (metodo === 'PUT' && ruta === '/v1/subbots/comandos') {
                const r = this.#n.cambiarComandosSubbots((await this.#leer(req)).comandosOff, actor);
                if (!r.ok) throw new ErrorHttp(400, r.error);
                return responder(200, { comandosOff: this.#n.comandosSubbots() });
            }
            if (metodo === 'GET' && ruta === '/v1/sesiones') {
                return responder(200, this.#n.listarSesiones({ cursor: q.get('cursor'), limite, estado: q.get('estado') ?? undefined, tipo: q.get('tipo') ?? undefined }));
            }
            if (metodo === 'POST' && (m = ruta.match(/^\/v1\/sesiones\/([\w-]{1,40})\/(reiniciar|detener)$/))) {
                if (!(await this.#n.accionSesion(m[1]!, m[2] as 'reiniciar' | 'detener', actor))) throw new ErrorHttp(404, 'Sesión no encontrada');
                return responder(200, { ok: true });
            }
            if (metodo === 'POST' && (m = ruta.match(/^\/v1\/sesiones\/([\w-]{1,40})\/vincular$/))) {
                const c = await this.#leer(req);
                if (typeof c.numero !== 'string') throw new ErrorHttp(400, 'Falta el número');
                return responder(200, await this.#n.vincular(m[1]!, c.numero, actor));
            }
            if (metodo === 'DELETE' && (m = ruta.match(/^\/v1\/sesiones\/([\w-]{1,40})$/))) {
                if (req.headers['x-confirmar'] !== 'borrar') throw new ErrorHttp(428, 'Falta la confirmación (cabecera X-Confirmar: borrar)');
                if (!(await this.#n.accionSesion(m[1]!, 'borrar', actor))) throw new ErrorHttp(404, 'Sesión no encontrada');
                return responder(200, { ok: true });
            }
            if (metodo === 'POST' && ruta === '/v1/subbots') {
                const c = await this.#leer(req);
                if (typeof c.numero !== 'string') throw new ErrorHttp(400, 'Falta el número');
                return responder(201, await this.#n.crearSubbot(c.numero, actor));
            }
            if (metodo === 'GET' && ruta === '/v1/usuarios') {
                const buscar = (q.get('buscar') ?? '').slice(0, 40) || undefined;
                return responder(200, this.#n.listarUsuarios({ cursor: q.get('cursor'), limite, buscar }));
            }
            if (metodo === 'GET' && ruta === '/v1/owners') return responder(200, { items: this.#n.listarOwners() });
            if ((metodo === 'PUT' || metodo === 'DELETE') && (m = ruta.match(/^\/v1\/owners\/([\w.:@%+-]{3,120})$/))) {
                // Da control total del bot: se pide confirmación explícita, igual que al borrar.
                const que = metodo === 'PUT' ? 'dar' : 'quitar';
                if (req.headers['x-confirmar'] !== que) throw new ErrorHttp(428, `Falta la confirmación (cabecera X-Confirmar: ${que})`);
                const r = this.#n.ponerOwner(decodeURIComponent(m[1]!), metodo === 'PUT', actor);
                if (!r.ok) throw new ErrorHttp(r.codigo ?? 400, r.error);
                return responder(200, { items: this.#n.listarOwners() });
            }
            if (metodo === 'PATCH' && (m = ruta.match(/^\/v1\/usuarios\/([\w.:@%-]{3,120})$/))) {
                const c = await this.#leer(req);
                const cambios: { rol?: string; activo?: boolean } = {};
                if (c.rol !== undefined) {
                    if (!['usuario', 'moderador', 'admin'].includes(String(c.rol))) throw new ErrorHttp(400, 'Rol inválido');
                    cambios.rol = String(c.rol);
                }
                if (c.activo !== undefined) {
                    if (typeof c.activo !== 'boolean') throw new ErrorHttp(400, 'activo debe ser true o false');
                    cambios.activo = c.activo;
                }
                if (!this.#n.cambiarUsuario(decodeURIComponent(m[1]!), cambios, actor)) throw new ErrorHttp(404, 'Usuario no encontrado o sin cambios');
                return responder(200, { ok: true });
            }
            if (metodo === 'POST' && (m = ruta.match(/^\/v1\/usuarios\/([\w.:@%+-]{3,120})\/dinero$/))) {
                const c = await this.#leer(req);
                // "max" = dinero infinito (el tope que se puede guardar)
                const texto = String(c.cantidad ?? '').replace(/[.,\s$]/g, '');
                const cantidad = texto === 'max' ? Number.MAX_VALUE : /^-?\d{1,308}$/.test(texto) ? Number(texto) : NaN;
                if (!Number.isFinite(cantidad) || cantidad === 0) throw new ErrorHttp(400, 'Cantidad inválida');
                const r = this.#n.darDinero(decodeURIComponent(m[1]!), cantidad, actor);
                if (!r) throw new ErrorHttp(400, 'Número inválido o no tiene tanto dinero para quitar');
                return responder(200, r);
            }
            if (metodo === 'GET' && ruta === '/v1/plugins') return responder(200, this.#n.listarPlugins());
            if (metodo === 'POST' && (m = ruta.match(/^\/v1\/plugins\/([a-z0-9.-]{1,60})$/))) {
                const c = await this.#leer(req);
                if (typeof c.activo !== 'boolean') throw new ErrorHttp(400, 'activo debe ser true o false');
                if (!this.#n.activarPlugin(m[1]!, c.activo, actor)) throw new ErrorHttp(404, 'Plugin no encontrado');
                return responder(200, { ok: true });
            }
            if (metodo === 'GET' && ruta === '/v1/auditoria') return responder(200, this.#n.auditoria(limite));
            if (metodo === 'GET' && ruta === '/v1/incidentes') return responder(200, this.#n.incidentes(limite));
            if (metodo === 'POST' && ruta === '/v1/grupos/sincronizar') {
                try { return responder(200, await this.#n.sincronizarGrupos(actor)); } catch (e) { throw new ErrorHttp(409, (e as Error).message); }
            }
            if (metodo === 'POST' && (m = ruta.match(/^\/v1\/grupos\/([\w.:@%-]{3,120})\/salir$/))) {
                if (req.headers['x-confirmar'] !== 'salir') throw new ErrorHttp(428, 'Falta la confirmación (cabecera X-Confirmar: salir)');
                try { await this.#n.salirDeGrupo(decodeURIComponent(m[1]!), actor); } catch (e) { throw new ErrorHttp(409, (e as Error).message); }
                return responder(200, { ok: true });
            }
            if (metodo === 'GET' && ruta === '/v1/grupos') return responder(200, this.#n.listarGrupos({ cursor: url.searchParams.get('cursor'), limite }));
            if (metodo === 'PATCH' && (m = ruta.match(/^\/v1\/grupos\/([\w.:@%-]{3,120})$/))) {
                const c = await this.#leer(req);
                if (c.activo !== undefined && typeof c.activo !== 'boolean') throw new ErrorHttp(400, 'activo debe ser true o false');
                if (c.code !== undefined && typeof c.code !== 'boolean') throw new ErrorHttp(400, 'code debe ser true o false');
                if (c.mas18 !== undefined && typeof c.mas18 !== 'boolean') throw new ErrorHttp(400, 'mas18 debe ser true o false');
                const pr = c.proteccion as Record<string, boolean> | undefined;
                if (pr !== undefined && (!pr || typeof pr !== 'object' || !Object.keys(pr).length || Object.entries(pr).some(([k, v]) => !(CLAVES_PROTECCION as string[]).includes(k) || typeof v !== 'boolean'))) throw new ErrorHttp(400, 'proteccion: ' + CLAVES_PROTECCION.join(', ') + ' con true o false');
                const cb = c.comandosBloqueados as unknown[] | undefined;
                if (cb !== undefined && (!Array.isArray(cb) || cb.length > 2_000 || cb.some((x) => typeof x !== 'string'))) throw new ErrorHttp(400, 'comandosBloqueados debe ser una lista de comandos');
                if (c.activo === undefined && c.code === undefined && c.mas18 === undefined && !pr && cb === undefined) throw new ErrorHttp(400, 'Manda activo, code, mas18, proteccion o comandosBloqueados');
                if (!this.#n.cambiarGrupo(decodeURIComponent(m[1]!), { activo: c.activo as boolean | undefined, code: c.code as boolean | undefined, mas18: c.mas18 as boolean | undefined, proteccion: pr, comandosBloqueados: cb as string[] | undefined }, actor)) throw new ErrorHttp(404, 'Grupo no encontrado');
                return responder(200, { ok: true });
            }
            if (metodo === 'GET' && ruta === '/v1/copias') return responder(200, this.#n.copias());
            if (metodo === 'POST' && ruta === '/v1/copias') return responder(201, await this.#n.crearCopia(actor));
            if (metodo === 'POST' && ruta === '/v1/sesion/revocar') {
                this.#n.revocarTodo(actor);
                return responder(200, { ok: true });
            }
            if (metodo === 'GET' && ruta === '/v1/dispositivos') return responder(200, this.#n.dispositivos());
            if (metodo === 'DELETE' && (m = ruta.match(/^\/v1\/dispositivos\/([\w-]{1,40})$/))) {
                if (!this.#n.revocarDispositivo(m[1]!, actor)) throw new ErrorHttp(404, 'Dispositivo no encontrado');
                return responder(200, { ok: true });
            }
            if (metodo === 'GET' && ruta === '/v1/eventos') return this.#abrirSse(req, res);
            throw new ErrorHttp(404, 'Ruta no encontrada');
        } catch (e) {
            if (e instanceof ErrorHttp) return this.#json(res, e.estado, { error: e.message });
            const err = e as Error & { codigo?: string };
            if (err.name === 'Rechazo') return this.#json(res, 409, { error: err.message, codigo: err.codigo });
            this.#log.error({ err: err.message }, 'error en la API de administración');
            return this.#json(res, 500, { error: 'Error interno' });
        }
    }

    async #archivoApp([nombre, tipo]: [string, string], soloCabeceras: boolean, res: http.ServerResponse): Promise<void> {
        const ruta = new URL(nombre, DIR_APP);
        const info = await stat(ruta).catch(() => null);
        if (!info?.isFile()) throw new ErrorHttp(404, 'La app no está publicada');
        res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': info.size, ...(nombre.endsWith('.apk') ? { 'Content-Disposition': 'attachment; filename="AsunaNexusAdmin.apk"' } : {}) });
        if (soloCabeceras) { res.end(); return; }
        // Si el teléfono corta la descarga, pipeline cierra el archivo.
        await pipeline(createReadStream(ruta), res).catch(() => {});
    }

    #autenticar(req: http.IncomingMessage): DatosToken {
        const h = req.headers.authorization ?? '';
        const token = h.startsWith('Bearer ') ? h.slice(7) : '';
        const d = token && verificarToken(token, this.#o.secretoTokens, this.#n.revocadosAntes());
        if (!d) throw new ErrorHttp(401, 'Token inválido o vencido');
        return d;
    }

    #abrirSse(req: http.IncomingMessage, res: http.ServerResponse): void {
        if (this.#sse.size >= MAX_SSE) throw new ErrorHttp(503, 'Demasiadas conexiones en vivo');
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write(`event: resumen\ndata: ${JSON.stringify(this.#n.resumen())}\n\n`);
        this.#sse.add(res);
        const enviar = (texto: string) => {
            if (res.writableEnded || res.destroyed) return cerrar();
            // Backpressure: si el celular no alcanza a leer, se corta en vez de acumular en memoria. Con destroy() y no
            // end(): end() espera a que lea lo pendiente, y escribir mientras tanto lanza un error que tumbaría el bot.
            if (res.writableLength > 64 * 1024) { cerrar(); res.destroy(); return; }
            res.write(texto);
        };
        const quitar = this.#n.suscribir((evento, datos) => enviar(`event: ${evento}\ndata: ${JSON.stringify(datos)}\n\n`));
        const latido = setInterval(() => enviar(': latido\n\n'), 25_000);
        latido.unref();
        let cerrado = false;
        const cerrar = () => {
            if (cerrado) return;
            cerrado = true;
            clearInterval(latido); quitar(); this.#sse.delete(res);
        };
        res.on('error', cerrar);
        req.on('close', cerrar);
        res.on('close', cerrar);
    }

    #dentroDelLimite(cache: CacheLRU<string, number[]>, clave: string, max: number): boolean {
        const ahora = Date.now();
        const ventana = cache === this.#intentos ? 60_000 : 10_000;
        const usos = (cache.get(clave) ?? []).filter((t) => ahora - t < ventana);
        if (usos.length >= max) return false;
        usos.push(ahora);
        cache.set(clave, usos);
        return true;
    }

    #leer(req: http.IncomingMessage, max = MAX_CUERPO): Promise<Record<string, unknown>> {
        return new Promise((ok, no) => {
            if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return no(new ErrorHttp(415, 'Usa Content-Type: application/json'));
            let total = 0;
            let excedido = false;
            const partes: Buffer[] = [];
            req.on('data', (c: Buffer) => {
                if (excedido) return; // se descarta el resto sin guardarlo en memoria
                total += c.length;
                if (total > max) { excedido = true; partes.length = 0; no(new ErrorHttp(413, 'Cuerpo demasiado grande')); return; }
                partes.push(c);
            });
            req.on('end', () => {
                if (excedido) return;
                try {
                    const v: unknown = JSON.parse(Buffer.concat(partes).toString('utf8') || '{}');
                    if (!v || typeof v !== 'object' || Array.isArray(v)) return no(new ErrorHttp(400, 'Se esperaba un objeto JSON'));
                    ok(v as Record<string, unknown>);
                } catch { no(new ErrorHttp(400, 'JSON inválido')); }
            });
            req.on('error', no);
        });
    }

    #json(res: http.ServerResponse, estado: number, cuerpo: unknown): void {
        if (res.headersSent) return;
        const datos = JSON.stringify(cuerpo);
        res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(datos) });
        res.end(datos);
    }
}
