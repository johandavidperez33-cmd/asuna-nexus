// El equipo de Claude en el taller: encender y apagar skills, agentes y plugins, e instalar plugins.
// Todo queda en `<copia>/.claude/settings.local.json`: no cambia a Claude en el resto del servidor.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Catalogo } from './claude.ts';
import { corto, entornoLimpio, ErrorHttp, guardarJson, LISTA, OBJETO, texto } from './comun.ts';

const PLUGIN = /^[\w.][\w.-]{0,79}@[\w.][\w.-]{0,79}$/;
const REPO = /^[A-Za-z0-9][\w.-]{0,38}\/[\w.][\w.-]{0,99}$/;
const ACCIONES = { instalar: 'install', encender: 'enable', apagar: 'disable', quitar: 'uninstall', actualizar: 'update' } as const;
type Accion = keyof typeof ACCIONES;

/** Planes: qué queda encendido y con cuánto esfuerzo. El Owner puede afinar después cada interruptor. */
export const PLANES = {
    completo: { esfuerzo: 'high', extras: true, skills: [] as string[], agentes: [] as string[] },
    medio: { esfuerzo: 'medium', extras: false, skills: ['systematic-debugging', 'test-driven-development', 'typescript-patterns', 'safety-guard'], agentes: ['revisor-asuna', 'medico-bot'] },
    original: { esfuerzo: '', extras: false, skills: [] as string[], agentes: [] as string[] },
} as const;
export type Plan = keyof typeof PLANES;
export const esPlan = (x: string): x is Plan => Object.hasOwn(PLANES, x);

export interface Plugin { id: string; version: string; encendido: boolean; propio: boolean }
export interface Ofrecido { id: string; nombre: string; descripcion: string; tienda: string; instalaciones: number; puesto: boolean }

export class Equipo {
    readonly #programa: string[];
    readonly #copia: string;
    readonly #ajustes: string;
    #cola: Promise<unknown> = Promise.resolve();
    #tienda: { hasta: number; lista: Ofrecido[] } | null = null;

    constructor(o: { programa: string[]; copia: string }) {
        this.#programa = o.programa;
        this.#copia = o.copia;
        this.#ajustes = path.join(o.copia, '.claude/settings.local.json');
    }

    /** Lo que ve la app: cada skill y agente con su interruptor. Las skills de un plugin van con su plugin. */
    lista(c: Catalogo): Record<string, unknown> {
        const a = this.#leer();
        const apagados = new Set(Object.entries(OBJETO(a.enabledPlugins)).filter(([, v]) => v === false).map(([id]) => id.split('@')[0]));
        const conPlugin = (n: string) => !n.includes(':') || !apagados.has(n.split(':')[0]);
        const skills = OBJETO(a.skillOverrides), negados = new Set(LISTA(OBJETO(a.permissions).deny));
        return {
            skills: c.skills.map((s) => ({ ...s, encendida: skills[s.nombre] !== 'off' && conPlugin(s.nombre), plugin: s.nombre.includes(':') ? s.nombre.split(':')[0] : '' })),
            permisos: LISTA(OBJETO(a.permissions).allow).map(texto).filter(Boolean),
            agentes: c.agentes.map((x) => ({ ...x, encendido: !negados.has(`Agent(${x.nombre})`) && conPlugin(x.nombre), plugin: x.nombre.includes(':') ? x.nombre.split(':')[0] : '' })),
        };
    }

    skill(nombre: string, encender: boolean): Promise<void> {
        return this.#uno(async () => {
            const a = this.#leer(), s = { ...OBJETO(a.skillOverrides) };
            if (encender) delete s[nombre]; else s[nombre] = 'off';
            guardarJson(this.#ajustes, { ...a, skillOverrides: s }, 2);
        });
    }

    agente(nombre: string, encender: boolean): Promise<void> {
        return this.#uno(async () => {
            const a = this.#leer(), p = OBJETO(a.permissions), regla = `Agent(${nombre})`;
            const deny = LISTA(p.deny).filter((x) => x !== regla);
            if (!encender) deny.push(regla);
            guardarJson(this.#ajustes, { ...a, permissions: { ...p, deny } }, 2);
        });
    }

    /** Pone todos los interruptores de un plan de una sola vez. Los permisos guardados y lo demás no se tocan. */
    plan(nombre: Plan, c: Catalogo): Promise<void> {
        const { extras, skills, agentes } = PLANES[nombre];
        return this.#uno(async () => {
            const plugins = await this.plugins();
            const a = this.#leer(), p = OBJETO(a.permissions);
            const deny = LISTA(p.deny).filter((x) => !/^Agent\(.*\)$/.test(texto(x)));
            // Las que ya estaban apagadas y Claude no nombra siguen apagadas, salvo en el plan completo.
            const apagadas = extras ? {} : { ...OBJETO(a.skillOverrides) };
            if (!extras) {
                for (const s of c.skills) {
                    if (s.nombre.includes(':')) continue;
                    if (s.origen === 'built-in' || (skills as readonly string[]).includes(s.nombre)) delete apagadas[s.nombre];
                    else apagadas[s.nombre] = 'off';
                }
                for (const x of c.agentes) if (x.origen && !x.nombre.includes(':') && !(agentes as readonly string[]).includes(x.nombre)) deny.push(`Agent(${x.nombre})`);
            }
            const enabledPlugins = { ...OBJETO(a.enabledPlugins), ...Object.fromEntries(plugins.map((x) => [x.id, extras])) };
            guardarJson(this.#ajustes, { ...a, enabledPlugins, permissions: { ...p, deny }, skillOverrides: apagadas }, 2);
        });
    }

    /** Quita un permiso que se dio con "Sí, siempre": vuelve a preguntar. */
    olvidar(regla: string): Promise<void> {
        return this.#uno(async () => {
            const a = this.#leer(), p = OBJETO(a.permissions), allow = LISTA(p.allow);
            if (!allow.includes(regla)) throw new ErrorHttp(404, 'Ese permiso ya no está');
            guardarJson(this.#ajustes, { ...a, permissions: { ...p, allow: allow.filter((x) => x !== regla) } }, 2);
        });
    }

    async plugins(): Promise<Plugin[]> {
        const l = LISTA(JSON.parse(await this.#claude(['plugin', 'list', '--json'], 20_000)));
        return l.map(OBJETO)
            .filter((x) => !texto(x.id).endsWith('@builtin') && (!x.projectPath || x.projectPath === this.#copia))
            .map((x) => ({ id: texto(x.id), version: texto(x.version), encendido: x.enabled === true, propio: x.scope === 'local' }));
    }

    /** Busca en las tiendas de plugins que Claude ya conoce; primero los más instalados. */
    async buscar(q: string): Promise<Ofrecido[]> {
        if (!this.#tienda || this.#tienda.hasta < Date.now()) {
            const r = OBJETO(JSON.parse(await this.#claude(['plugin', 'list', '--available', '--json'], 60_000)));
            const puestos = new Set(LISTA(r.installed).map((x) => texto(OBJETO(x).id)));
            const lista = LISTA(r.available).map(OBJETO).map((x) => ({
                id: texto(x.pluginId), nombre: texto(x.name), descripcion: corto(texto(x.description), 240), tienda: texto(x.marketplaceName),
                instalaciones: Number(x.installCount) || 0, puesto: puestos.has(texto(x.pluginId)),
            })).filter((x) => PLUGIN.test(x.id)).sort((a, b) => b.instalaciones - a.instalaciones);
            this.#tienda = { hasta: Date.now() + 10 * 60_000, lista };
        }
        const palabras = q.toLowerCase().split(/\s+/).filter(Boolean);
        return this.#tienda.lista.filter((x) => { const t = `${x.id} ${x.descripcion}`.toLowerCase(); return palabras.every((p) => t.includes(p)); }).slice(0, 30);
    }

    plugin(accion: string, id: string): Promise<void> {
        if (!Object.hasOwn(ACCIONES, accion) || !PLUGIN.test(id)) throw new ErrorHttp(400, 'Plugin inválido');
        return this.#uno(async () => {
            const actual = (await this.plugins()).find((p) => p.id === id);
            if (accion !== 'instalar' && !actual) throw new ErrorHttp(404, 'Ese plugin no está instalado');
            if ((accion === 'quitar' || accion === 'actualizar') && !actual?.propio) throw new ErrorHttp(409, 'Ese plugin viene con tu cuenta: aquí solo se puede encender o apagar');
            await this.#claude(['plugin', ACCIONES[accion as Accion], id, '--scope', 'local'], 150_000);
            this.#tienda = null;
        });
    }

    /** Agrega una tienda de plugins: solo repositorios públicos de GitHub, escritos `dueño/nombre`. */
    tienda(repo: string): Promise<void> {
        const limpio = repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
        if (!REPO.test(limpio)) throw new ErrorHttp(400, 'Escríbelo así: dueño/nombre');
        return this.#uno(async () => { await this.#claude(['plugin', 'marketplace', 'add', limpio, '--scope', 'local'], 150_000); this.#tienda = null; });
    }

    /** Uno a la vez: dos cambios juntos podrían pisarse en el mismo archivo. */
    #uno<T>(f: () => Promise<T>): Promise<T> {
        const r = this.#cola.then(f);
        this.#cola = r.catch(() => { /* lo recibe quien lo pidió */ });
        return r;
    }

    #leer(): Record<string, unknown> {
        const s = fs.lstatSync(this.#ajustes, { throwIfNoEntry: false });
        if (!s) return {};
        try {
            const j = JSON.parse(fs.readFileSync(this.#ajustes, 'utf8')) as unknown;
            if (s.isFile() && j && typeof j === 'object' && !Array.isArray(j)) return j as Record<string, unknown>;
        } catch { /* sigue */ }
        // Mejor avisar que borrar lo que haya.
        throw new ErrorHttp(500, 'El archivo de ajustes de la copia está dañado');
    }

    #claude(args: string[], ms: number): Promise<string> {
        const [programa, ...previos] = this.#programa;
        return new Promise((si, no) => {
            execFile(programa!, [...previos, ...args], { cwd: this.#copia, env: entornoLimpio(), timeout: ms, maxBuffer: 64 * 1024 * 1024 }, (e, salida, error) => {
                if (!e) return si(salida);
                const motivo = (error || salida).trim().split('\n').at(-1) ?? '';
                no(new ErrorHttp(502, e.killed ? 'Tardó demasiado. Intenta otra vez.' : `Claude no pudo: ${corto(motivo, 300)}`));
            }).stdin?.end();
        });
    }
}
