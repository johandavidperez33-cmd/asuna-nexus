// Puerta del taller: lo único que la app puede pedir. Escucha solo dentro del servidor; Caddy pone el HTTPS.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { claveCorrecta, sha256 } from '../admin/auth.ts';
import type { Adjuntos } from './adjuntos.ts';
import type { Conversacion, Evento } from './claude.ts';
import type { Codigo } from './codigo.ts';
import { ErrorHttp, LISTA, OBJETO, texto as cadena } from './comun.ts';
import { esPlan, PLANES, type Equipo } from './equipo.ts';
import type { Muestras } from './muestras.ts';

const TREINTA_DIAS = 30 * 24 * 60 * 60_000;

interface Dispositivo { hash: string; nombre: string; visto: number }
export interface OpcionesTaller {
    claveHash: string;
    datos: string;
    conversacion: Conversacion;
    equipo: Equipo;
    codigo: Codigo;
    adjuntos: Adjuntos;
    muestras: Muestras;
    estadoBot: () => Promise<Record<string, unknown>>;
    registro: () => Promise<unknown[]>;
    /** Carpeta con `asuna-taller.apk` y `version.json`. */
    app: string;
}

export function crearTaller(o: OpcionesTaller): http.Server {
    if (!/^[0-9a-f]{64}$/.test(o.claveHash)) throw new Error('Falta TALLER_CLAVE_HASH');
    const c = o.conversacion;
    const archivo = path.join(o.datos, 'dispositivos.json');
    let dispositivos: Dispositivo[] = fs.existsSync(archivo) ? JSON.parse(fs.readFileSync(archivo, 'utf8')) as Dispositivo[] : [];
    const guardar = () => { fs.writeFileSync(`${archivo}.tmp`, JSON.stringify(dispositivos), { mode: 0o600 }); fs.renameSync(`${archivo}.tmp`, archivo); };
    const intentos = new Map<string, { n: number; hasta: number }>();
    const abiertos = new Map<http.ServerResponse, string>();

    const frenar = (ip: string) => {
        const ahora = Date.now();
        if (intentos.size > 5000) for (const [k, v] of intentos) if (v.hasta < ahora) intentos.delete(k);
        const i = intentos.get(ip);
        if (!i || i.hasta < ahora) { intentos.set(ip, { n: 1, hasta: ahora + 60_000 }); return; }
        if (++i.n > 5) throw new ErrorHttp(429, 'Demasiados intentos. Espera un minuto.');
    };
    const entrar = (req: http.IncomingMessage): Dispositivo => {
        const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1];
        const d = token && dispositivos.find((x) => x.hash === sha256(token));
        if (!d || Date.now() - d.visto > TREINTA_DIAS) throw new ErrorHttp(401, 'Vuelve a entrar con tu clave');
        if (Date.now() - d.visto > 60 * 60_000) { d.visto = Date.now(); guardar(); }
        return d;
    };
    const leer = async (req: http.IncomingMessage, max = 64 * 1024): Promise<Record<string, unknown>> => {
        const trozos: Buffer[] = [];
        let total = 0;
        for await (const t of req as AsyncIterable<Buffer>) {
            if ((total += t.length) > max) throw new ErrorHttp(413, 'Es demasiado grande');
            trozos.push(t);
        }
        try {
            const j = JSON.parse(Buffer.concat(trozos).toString('utf8') || '{}') as unknown;
            if (j && typeof j === 'object' && !Array.isArray(j)) return j as Record<string, unknown>;
        } catch { /* sigue */ }
        throw new ErrorHttp(400, 'Mensaje inválido');
    };
    const json = (res: http.ServerResponse, codigo: number, datos: unknown) => {
        res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end(JSON.stringify(datos));
    };
    const resumen = () => ({
        trabajando: c.trabajando, pendientes: c.pendientes, ajustes: c.ajustes, contexto: c.contexto, uso: c.uso, semana: c.semana, tokens: c.consumo.resumen(),
    });

    const historial = (desde: number) => ({ eventos: c.desde(desde), parcial: c.parcial, primero: c.desde(0)[0]?.n ?? 0 });

    const transmitir = (req: http.IncomingMessage, res: http.ServerResponse, d: Dispositivo, desde: number) => {
        // Un teléfono usa una sola conexión en vivo: la anterior quedó muerta (cambio de red, app cerrada de golpe).
        for (const [viejo, hash] of abiertos) if (hash === d.hash) { abiertos.delete(viejo); viejo.destroy(); }
        if (abiertos.size >= 10) throw new ErrorHttp(503, 'Demasiadas conexiones');
        // `identity`: si Caddy comprime este flujo, retiene los datos y la app se queda en "conectando…".
        res.writeHead(200, { 'content-type': 'text/event-stream', 'content-encoding': 'identity', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' });
        const mandar = (tipo: string, datos: unknown) => {
            // Un teléfono que no lee no puede llenar la memoria: se corta y al volver recibe lo que faltó.
            if (res.writableLength > 8 * 1024 * 1024) { res.destroy(); return; }
            res.write(`event: ${tipo}\ndata: ${JSON.stringify(datos)}\n\n`);
        };
        const evento = (e: Evento) => mandar('evento', e);
        const parcial = (texto: string) => mandar('parcial', { texto });
        const estado = () => mandar('estado', resumen());
        mandar('historial', historial(desde));
        estado();
        c.on('evento', evento).on('parcial', parcial).on('estado', estado);
        const latido = setInterval(() => res.write(': ok\n\n'), 20_000);
        abiertos.set(res, d.hash);
        res.on('close', () => {
            clearInterval(latido);
            abiertos.delete(res);
            c.off('evento', evento).off('parcial', parcial).off('estado', estado);
        });
    };

    const atender = async (req: http.IncomingMessage, res: http.ServerResponse) => {
        const url = new URL(req.url ?? '/', 'http://x');
        const ruta = `${req.method} ${url.pathname}`;
        if (ruta === 'GET /taller/version.json' || ruta === 'GET /taller/asuna-taller.apk') {
            const f = path.join(o.app, path.basename(url.pathname));
            const s = fs.statSync(f, { throwIfNoEntry: false });
            if (!s) throw new ErrorHttp(404, 'Todavía no hay app publicada');
            res.writeHead(200, { 'content-type': f.endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/json', 'content-length': s.size, 'cache-control': 'no-cache' });
            fs.createReadStream(f).on('error', () => res.destroy()).pipe(res);
            return;
        }
        if (ruta === 'POST /taller/entrar') {
            // Caddy agrega la IP real al final; lo que mande el visitante queda antes y no cuenta.
            frenar(String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress).split(',').at(-1)!.trim());
            const b = await leer(req);
            if (typeof b.clave !== 'string' || !claveCorrecta(b.clave.trim(), o.claveHash)) throw new ErrorHttp(401, 'Clave incorrecta');
            const token = crypto.randomBytes(32).toString('base64url');
            dispositivos = [...dispositivos, { hash: sha256(token), nombre: String(b.dispositivo ?? '').slice(0, 60), visto: Date.now() }].slice(-5);
            guardar();
            return json(res, 200, { token });
        }
        const d = entrar(req);
        if (ruta === 'GET /taller/eventos') return transmitir(req, res, d, Number(url.searchParams.get('desde')) || 0);
        // Lo mismo en una respuesta corta, para cuando la red no deja pasar la conexión en vivo.
        if (ruta === 'GET /taller/aldia') return json(res, 200, { historial: historial(Number(url.searchParams.get('desde')) || 0), estado: resumen() });
        if (ruta === 'GET /taller/muestra') {
            const m = await o.muestras.leer(url.searchParams.get('id') ?? '');
            res.writeHead(200, { 'content-type': m.tipo, 'content-length': m.datos.length, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
            return void res.end(m.datos);
        }
        if (ruta === 'GET /taller/bot') return json(res, 200, await o.estadoBot());
        if (ruta === 'POST /taller/mensaje') {
            const b = await leer(req);
            const texto = cadena(b.texto).trim(), ids = LISTA(b.adjuntos).map(cadena);
            if (texto.length > 20_000) throw new ErrorHttp(413, 'El mensaje es muy largo');
            if (ids.length > 10) throw new ErrorHttp(400, 'Máximo 10 archivos por mensaje');
            if (!texto && !ids.length) throw new ErrorHttp(400, 'Escribe algo');
            const adjuntos = [];
            for (const id of ids) adjuntos.push(await o.adjuntos.preparar(id)); // de a uno: un video usa bastante procesador
            c.enviar(texto, adjuntos);
            return json(res, 200, { ok: true });
        }
        if (ruta === 'POST /taller/permiso') {
            const b = await leer(req);
            if (typeof b.id !== 'string' || typeof b.si !== 'boolean') throw new ErrorHttp(400, 'Respuesta inválida');
            const respuestas = Object.fromEntries(Object.entries(OBJETO(b.respuestas)).map(([k, v]) => [k, cadena(v)]));
            if (!c.responder(b.id, b.si, respuestas, b.siempre === true)) throw new ErrorHttp(409, 'Ese permiso ya no está pendiente');
            return json(res, 200, { ok: true });
        }
        if (ruta === 'POST /taller/adjunto') return json(res, 200, await o.adjuntos.guardar(url.searchParams.get('nombre') ?? '', req, Number(req.headers['content-length']) || 0));

        if (ruta === 'POST /taller/ajustes') {
            const b = await leer(req);
            const dado = (k: string) => (b[k] === undefined ? {} : { [k]: cadena(b[k]) });
            return json(res, 200, await c.ajustar({ ...dado('modelo'), ...dado('esfuerzo'), ...dado('modo') }));
        }
        if (ruta === 'POST /taller/plan') {
            const plan = cadena((await leer(req)).plan);
            if (!esPlan(plan)) throw new ErrorHttp(400, 'Ese plan no existe');
            if (c.trabajando) throw new ErrorHttp(409, 'Espera a que Claude termine para cambiar de plan');
            const k = await c.catalogo();
            c.anotarPlan('');
            await o.equipo.plan(plan, k);
            const { esfuerzo, extras } = PLANES[plan];
            if (!esfuerzo || k.modelos.find((m) => m.id === c.ajustes.modelo)?.esfuerzos.includes(esfuerzo)) await c.ajustar({ esfuerzo });
            // Lo elegido queda guardado aunque falle una conexión: se avisa, y tocar el plan otra vez lo reintenta.
            c.anotarPlan(plan);
            c.renovar();
            await c.todasLasConexiones(extras).catch((e: unknown) => { throw e instanceof ErrorHttp ? new ErrorHttp(e.codigo, `El plan quedó guardado, pero falta una parte. ${e.message} Toca el plan de nuevo para completarlo.`) : e; });
            return json(res, 200, c.ajustes);
        }
        if (ruta === 'GET /taller/consumo') return json(res, 200, { ...c.consumo.detalle(), contexto: c.contexto, uso: c.uso, semana: c.semana });

        // Equipo: skills, agentes, plugins y conexiones.
        if (ruta === 'GET /taller/equipo') {
            const k = await c.catalogo(url.searchParams.has('fresco'));
            return json(res, 200, { modelos: k.modelos, comandos: k.comandos, ...o.equipo.lista(k) });
        }
        if (ruta === 'POST /taller/olvidar') {
            await o.equipo.olvidar(cadena((await leer(req)).regla));
            c.renovar();
            return json(res, 200, { ok: true });
        }
        if (ruta === 'POST /taller/skill' || ruta === 'POST /taller/agente') {
            const b = await leer(req), k = await c.catalogo(), esSkill = ruta.endsWith('skill');
            const nombre = cadena(b.nombre);
            if (typeof b.encender !== 'boolean' || !(esSkill ? k.skills : k.agentes).some((x) => x.nombre === nombre)) throw new ErrorHttp(404, 'No existe en tu equipo');
            if (esSkill && nombre.includes(':')) throw new ErrorHttp(409, 'Esa skill viene en un plugin: apaga el plugin');
            await (esSkill ? o.equipo.skill(nombre, b.encender) : o.equipo.agente(nombre, b.encender));
            c.anotarPlan('');
            c.renovar();
            return json(res, 200, { ok: true });
        }
        if (ruta === 'GET /taller/plugins') {
            const q = url.searchParams.get('buscar');
            return json(res, 200, { plugins: q === null ? await o.equipo.plugins() : await o.equipo.buscar(q.slice(0, 100)) });
        }
        if (ruta === 'POST /taller/plugins') {
            const b = await leer(req);
            if (b.tienda !== undefined) await o.equipo.tienda(cadena(b.tienda));
            else { await o.equipo.plugin(cadena(b.accion), cadena(b.id)); c.anotarPlan(''); c.renovar(); }
            return json(res, 200, { ok: true });
        }
        if (ruta === 'GET /taller/conexiones') return json(res, 200, { conexiones: await c.conexionesListas() });
        if (ruta === 'POST /taller/conexiones') {
            const b = await leer(req), accion = b.accion;
            if (accion !== 'encender' && accion !== 'apagar' && accion !== 'reconectar') throw new ErrorHttp(400, 'Acción inválida');
            await c.conexion(cadena(b.nombre), accion);
            if (accion !== 'reconectar') c.anotarPlan('');
            return json(res, 200, { ok: true });
        }

        // Código y registro: solo lectura.
        const cual = url.searchParams.get('ruta') ?? '';
        if (ruta === 'GET /taller/cambios') return json(res, 200, await o.codigo.cambios());
        if (ruta === 'GET /taller/cambio') return json(res, 200, await o.codigo.cambio(cual));
        if (ruta === 'GET /taller/archivos') return json(res, 200, { archivos: await o.codigo.archivos() });
        if (ruta === 'GET /taller/archivo') return json(res, 200, await o.codigo.archivo(cual));
        if (ruta === 'GET /taller/registro') return json(res, 200, { lineas: await o.registro() });

        if (ruta === 'POST /taller/parar') return json(res, 200, { ok: c.parar() });
        if (ruta === 'POST /taller/nueva') { c.nueva(); return json(res, 200, { ok: true }); }
        if (ruta === 'POST /taller/salir') {
            const todos = (await leer(req)).todos === true;
            dispositivos = todos ? [] : dispositivos.filter((x) => x !== d);
            guardar();
            for (const [r, h] of abiertos) if (todos || h === d.hash) r.destroy();
            return json(res, 200, { ok: true });
        }
        throw new ErrorHttp(404, 'No existe');
    };

    const s = http.createServer((req, res) => {
        atender(req, res).catch((e: unknown) => {
            if (!(e instanceof ErrorHttp)) console.error('taller:', e);
            if (res.headersSent) { res.destroy(); return; }
            json(res, e instanceof ErrorHttp ? e.codigo : 500, { error: e instanceof ErrorHttp ? e.message : 'Algo falló en el servidor' });
        });
    });
    s.requestTimeout = 15 * 60_000; // un video de 100 MB con datos móviles lentos
    s.on('close', () => c.cerrar());
    return s;
}
