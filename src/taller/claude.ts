// Una sola conversación con Claude Code (el programa oficial, sin modificar), para el chat del taller.
// - En modo "Preguntar" lee libremente y edita SOLO la copia de trabajo; lo demás espera un "Aprobar" del Owner.
// - En modo "Automático" decide Claude, pero lo que toca el bot en vivo (SIEMPRE_PREGUNTAR) sigue esperando.
// - Si se cae o se reinicia, lo pendiente queda sin ejecutar y la conversación sigue donde iba.

import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { corto, entornoLimpio, ErrorHttp, guardarJson, leerJson, LISTA, OBJETO, puntas, texto } from './comun.ts';
import { Consumo } from './consumo.ts';

export interface Evento { n: number; t: number; tipo: string; [dato: string]: unknown }
/** Lo que el Owner adjunta: `bloques` va para Claude y `ficha` es lo que se ve en el chat. */
export interface Adjunto { bloques: unknown[]; ficha: { nombre: string; clase: string; mini?: string } }
interface Regla { toolName: string; ruleContent: string }
interface Pendiente { id: string; nombre: string; entrada: unknown; reglas?: Regla[] }
interface Esperando { si: (r: Record<string, unknown>) => void; no: (e: Error) => void; reloj: NodeJS.Timeout }

export const MODOS = ['default', 'plan', 'auto'] as const;
export const ESFUERZOS = ['', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
/** `modelo` 'default' y `esfuerzo` '' significan "lo que Claude recomiende". */
/** `plan` vacío: el Owner movió los interruptores a su manera. */
export interface Ajustes { modelo: string; esfuerzo: string; modo: string; plan: string }
export interface Catalogo {
    modelos: { id: string; nombre: string; descripcion: string; esfuerzos: string[] }[];
    comandos: { nombre: string; descripcion: string; pista: string }[];
    skills: { nombre: string; descripcion: string; origen: string; tokens: number }[];
    agentes: { nombre: string; descripcion: string; origen: string }[];
}
export interface Conexion { nombre: string; estado: string; origen: string }

/** Reglas para el modo automático. Son una red de seguridad, no un candado perfecto. */
export const siemprePreguntar = (vivo: string): string[] => [
    ...[vivo, '/var/lib/asuna-nexus', '/etc'].map((x) => `Edit(/${x}/**)`),
    ...['cd', 'cp *', 'mv *', 'rsync *', 'rm *', 'ln *', 'install *', 'tee *', 'sed -i *', 'chmod *', 'chown *'].map((x) => `Bash(${x} ${vivo}*)`),
    ...['restart', 'stop', 'start', 'reload', 'try-restart', 'disable', 'enable', 'mask', 'kill'].map((x) => `Bash(systemctl ${x} *)`),
    // Publicar la app y leer claves o la firma también pasa por el Owner.
    'Bash(*publicar.sh*)', 'Bash(*asuna-firma*)', 'Bash(*/etc/asuna*)', 'Read(//root/asuna-firma-taller/**)', 'Read(//etc/asuna-nexus/**)', 'Read(//etc/asuna-taller/**)',
    ...['git push *', 'git -C *', 'reboot *', 'shutdown *', 'sudo *', 'service *', 'rm -rf *', 'npm publish *', 'crontab *', 'ssh *', 'scp *'].map((x) => `Bash(${x})`),
];

export interface OpcionesClaude {
    programa: string[];
    /** Copia de trabajo: aquí puede editar sin preguntar. */
    copia: string;
    /** Carpeta privada con el historial y el número de la conversación. */
    datos: string;
    instrucciones: string;
    /** Otra carpeta que puede leer sin preguntar (el bot en vivo). Editarla sí pide permiso. */
    lectura?: string;
    /** Carpeta de los archivos que adjunta el Owner: solo esa, nunca el resto de `datos`. */
    adjuntos?: string;
    /** Conexiones (MCP) que cambian para el taller, en el formato de `--mcp-config`. */
    mcp?: Record<string, unknown>;
    /** Cambia las imágenes que Claude nombra por vistas previas que la app puede abrir. */
    mostrar?: (texto: string) => string;
    inactivoMs?: number;
    maxEventos?: number;
}

/** Lo que Claude propone recordar con "Sí, siempre". Nunca una herramienta entera: solo el comando o la ruta que se ve. */
function reglasDe(sugerencias: unknown): Regla[] {
    return LISTA(sugerencias).map(OBJETO).filter((x) => x.type === 'addRules' && x.behavior === 'allow').flatMap((x) => LISTA(x.rules).map(OBJETO))
        .map((x) => ({ toolName: texto(x.toolName), ruleContent: texto(x.ruleContent) })).filter((x) => x.toolName && x.ruleContent.replace(/[\s:*]/g, ''));
}

/** ¿Es una edición dentro de la copia? Se siguen los enlaces: `node_modules` apunta al bot en vivo. */
export function edicionLibre(copia: string, herramienta: string, entrada: unknown): boolean {
    if (!['Edit', 'Write', 'NotebookEdit'].includes(herramienta)) return false;
    const e = OBJETO(entrada);
    const pedido = e.file_path ?? e.notebook_path;
    if (typeof pedido !== 'string' || !path.isAbsolute(pedido)) return false;
    try {
        const raiz = fs.realpathSync(copia);
        let base = path.resolve(pedido);
        // Un enlace, aunque esté roto, nunca es una edición libre.
        if (fs.lstatSync(base, { throwIfNoEntry: false })?.isSymbolicLink()) return false;
        const resto: string[] = [];
        while (!fs.lstatSync(base, { throwIfNoEntry: false })) { resto.unshift(path.basename(base)); base = path.dirname(base); }
        const partes = path.relative(raiz, path.join(fs.realpathSync(base), ...resto)).split(path.sep);
        // .git y .claude pueden hacer que se ejecuten programas: siempre se preguntan.
        return partes[0] !== '' && partes[0] !== '..' && !partes.some((p) => ['.git', '.claude', 'node_modules'].includes(p));
    } catch { return false; }
}

/** Un cambio como lo ve un programador: líneas con - (sale) y + (entra), y lo que no cambia alrededor. */
export function cambioDe(nombre: string, e: Record<string, unknown>): string {
    const marcar = (s: string, m: string) => s.split('\n').map((l) => m + l);
    if (nombre === 'Write') return marcar(texto(e.content), '+').join('\n');
    if (nombre === 'NotebookEdit') return marcar(texto(e.new_source), '+').join('\n');
    if (nombre !== 'Edit') return '';
    const a = texto(e.old_string).split('\n'), b = texto(e.new_string).split('\n');
    let i = 0, f = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    while (f < a.length - i && f < b.length - i && a[a.length - 1 - f] === b[b.length - 1 - f]) f++;
    const igual = (l: string[]) => l.map((x) => ` ${x}`);
    return [...(e.replace_all === true ? ['@@ en todas las partes donde aparece @@'] : []), ...igual(a.slice(0, i)), ...a.slice(i, a.length - f).map((x) => `-${x}`),
        ...b.slice(i, b.length - f).map((x) => `+${x}`), ...igual(a.slice(a.length - f))].join('\n');
}

export class Conversacion extends EventEmitter {
    readonly #o: OpcionesClaude;
    readonly #historial: string;
    readonly #archivoSesion: string;
    #eventos: Evento[] = [];
    #n = 0;
    #hijo: ChildProcess | null = null;
    #sesion = '';
    #pendientes = new Map<string, Pendiente>();
    #esperando = new Map<string, Esperando>();
    #herramientas = new Map<string, string>();
    #ocupado = false;
    #hablo = false;
    #renovar = false;
    #inicio = 0;
    #parcial = '';
    #errores = '';
    #parado = false;
    #reloj: NodeJS.Timeout | undefined;
    #catalogo: Catalogo;
    #listo: Promise<void> = Promise.resolve();
    readonly consumo: Consumo;
    ajustes: Ajustes;
    /** Cuánto se ha usado del plan: `uso` son las 5 horas y `semana` los 7 días. */
    uso: { porcentaje: number; vuelve: number } | null = null;
    semana: { porcentaje: number; vuelve: number } | null = null;
    contexto: { usados: number; max: number; porcentaje: number } | null = null;

    constructor(o: OpcionesClaude) {
        super();
        this.setMaxListeners(50);
        this.#o = o;
        fs.mkdirSync(o.datos, { recursive: true, mode: 0o700 });
        this.#historial = path.join(o.datos, 'historial.jsonl');
        this.#archivoSesion = path.join(o.datos, 'sesion');
        if (fs.existsSync(this.#archivoSesion)) this.#sesion = fs.readFileSync(this.#archivoSesion, 'utf8').trim();
        this.consumo = new Consumo(path.join(o.datos, 'consumo.json'));
        const a = leerJson(path.join(o.datos, 'ajustes.json'));
        this.ajustes = {
            modelo: texto(a.modelo) || 'default',
            esfuerzo: ESFUERZOS.find((x) => x === a.esfuerzo) ?? '',
            modo: MODOS.find((x) => x === a.modo) ?? 'default',
            plan: texto(a.plan),
        };
        const c = leerJson(path.join(o.datos, 'catalogo.json')) as Partial<Catalogo>;
        this.#catalogo = { modelos: c.modelos ?? [], comandos: c.comandos ?? [], skills: c.skills ?? [], agentes: c.agentes ?? [] };
        const l = leerJson(path.join(o.datos, 'limites.json')) as Partial<Pick<Conversacion, 'uso' | 'semana'>>;
        this.uso = l.uso ?? null;
        this.semana = l.semana ?? null;
        this.#cargar();
    }

    get trabajando(): boolean { return this.#ocupado; }
    get parcial(): string { return this.#parcial; }
    get pendientes(): string[] { return [...this.#pendientes.keys()]; }
    desde(n: number): Evento[] { return this.#eventos.filter((e) => e.n > n); }

    /** Se puede escribir mientras trabaja: Claude lo lee en cuanto termina el paso que está haciendo. */
    enviar(mensaje: string, adjuntos: Adjunto[] = []): void {
        const contenido: unknown[] = adjuntos.flatMap((a) => a.bloques);
        if (mensaje) contenido.push({ type: 'text', text: mensaje });
        const hijo = this.#hijo ?? this.#arrancar();
        if (!this.#ocupado) this.#inicio = Date.now();
        this.#ocupado = true;
        this.#parado = false;
        clearTimeout(this.#reloj);
        this.#anotar('usuario', { texto: mensaje, adjuntos: adjuntos.map((a) => a.ficha) });
        this.#escribir(hijo, { type: 'user', message: { role: 'user', content: contenido } });
        this.#cambio();
    }

    /**
     * Responde un permiso, un plan o unas preguntas. Devuelve false si ya no estaba pendiente
     * (así un doble toque no hace nada).
     */
    responder(id: string, si: boolean, respuestas?: Record<string, string>, siempre = false): boolean {
        const p = this.#pendientes.get(id);
        if (!p || !this.#hijo) return false;
        let limpias: Record<string, string> | undefined;
        if (si && p.nombre === 'AskUserQuestion') {
            const preguntas = LISTA(OBJETO(p.entrada).questions).map((q) => texto(OBJETO(q).question));
            if (!preguntas.every((q) => typeof respuestas?.[q] === 'string' && respuestas[q].trim())) throw new ErrorHttp(400, 'Falta contestar una pregunta');
            limpias = Object.fromEntries(preguntas.map((q) => [q, corto(respuestas![q]!.trim(), 2000)]));
        }
        this.#pendientes.delete(id);
        const recordar = si && siempre && p.reglas?.length ? p.reglas : undefined;
        this.#anotar('permiso_respuesta', { id, si, ...(limpias && { respuestas: limpias }), ...(recordar && { siempre: true }) });
        this.#decidir(this.#hijo, limpias ? { ...p, entrada: { ...OBJETO(p.entrada), answers: limpias } } : p, si, recordar);
        this.#cambio();
        return true;
    }

    /** Cambia modelo, esfuerzo o modo. Si Claude está abierto, vale desde ya; se guarda para la próxima vez. */
    async ajustar(cambio: Partial<Ajustes>): Promise<Ajustes> {
        const { modelo, esfuerzo, modo } = cambio;
        if (modelo !== undefined && !(modelo === 'default' || this.#catalogo.modelos.some((m) => m.id === modelo))) throw new ErrorHttp(400, 'Ese modelo no está disponible');
        if (esfuerzo !== undefined && !ESFUERZOS.some((x) => x === esfuerzo)) throw new ErrorHttp(400, 'Ese esfuerzo no existe');
        if (modo !== undefined && !MODOS.some((x) => x === modo)) throw new ErrorHttp(400, 'Ese modo no existe');
        const hijo = this.#hijo;
        // Si Claude se cierra justo ahora, lo elegido se guarda igual: al volver a abrir arranca con eso.
        const avisar = async (que: string, datos: Record<string, unknown>) => {
            if (hijo && this.#hijo === hijo) await this.#pedir(hijo, que, datos).catch((e: unknown) => { if (!(e instanceof ErrorHttp && e.codigo === 503)) throw e; });
        };
        if (modelo !== undefined) { await avisar('set_model', { model: modelo }); this.#guardarAjustes({ modelo }); }
        if (esfuerzo !== undefined) {
            const quitar = !esfuerzo && !!this.ajustes.esfuerzo;
            if (esfuerzo) await avisar('apply_flag_settings', { settings: { effortLevel: esfuerzo } });
            this.#guardarAjustes({ esfuerzo });
            if (quitar) this.renovar();
        }
        if (modo !== undefined) { await avisar('set_permission_mode', { mode: modo }); this.#guardarAjustes({ modo }); }
        // Otro Claude alcanzó a abrir con lo anterior: se vuelve a abrir con lo nuevo.
        if (hijo && this.#hijo && this.#hijo !== hijo) this.renovar();
        return this.ajustes;
    }

    /** Modelos, comandos, skills y agentes que Claude tiene ahora. Preguntarlo no gasta tokens. */
    async catalogo(fresco = false): Promise<Catalogo> {
        if (fresco || !this.#catalogo.modelos.length) { this.#encender(); await this.#listo; }
        return this.#catalogo;
    }

    async conexiones(): Promise<Conexion[]> {
        const r = await this.#pedir(this.#encender(), 'mcp_status');
        // Solo nombre y estado: la configuración puede traer claves.
        return LISTA(r.mcpServers).map(OBJETO).map((m) => ({ nombre: texto(m.name), estado: texto(m.status), origen: texto(m.scope) }));
    }
    /** Espera (hasta 8 s) a que las conexiones terminen de abrir: así nadie ve "conectando" para siempre. */
    async conexionesListas(): Promise<Conexion[]> {
        let todas = await this.conexiones();
        for (let i = 0; i < 20 && todas.some((c) => c.estado === 'pending'); i++) {
            await new Promise((r) => setTimeout(r, 400));
            todas = await this.conexiones();
        }
        return todas;
    }
    async conexion(nombre: string, accion: 'encender' | 'apagar' | 'reconectar'): Promise<void> {
        const hijo = this.#encender();
        if (!(await this.conexiones()).some((c) => c.nombre === nombre)) throw new ErrorHttp(404, 'Esa conexión no existe');
        if (accion === 'reconectar') await this.#pedir(hijo, 'mcp_reconnect', { serverName: nombre }, 40_000);
        else await this.#pedir(hijo, 'mcp_toggle', { serverName: nombre, enabled: accion === 'encender' }, 40_000);
    }

    /** Enciende o apaga todas las conexiones; Claude lo recuerda para la copia. */
    async todasLasConexiones(encender: boolean): Promise<void> {
        const hijo = this.#encender();
        let faltan: Conexion[] = [];
        for (let vuelta = 0; vuelta < 3; vuelta++) {
            // Una conexión que todavía está abriendo ignora el cambio: se espera a que termine y luego se comprueba.
            faltan = (await this.conexionesListas()).filter((c) => (c.estado === 'disabled') === encender);
            if (!faltan.length) return;
            // Encender una conexión caída da error, pero queda encendida: no debe tumbar el plan.
            for (const c of faltan) await this.#pedir(hijo, 'mcp_toggle', { serverName: c.nombre, enabled: encender }, 40_000).catch(() => { /* se comprueba en la otra vuelta */ });
        }
        faltan = (await this.conexiones()).filter((c) => (c.estado === 'disabled') === encender);
        if (faltan.length) throw new ErrorHttp(502, `No pude ${encender ? 'encender' : 'apagar'} la conexión ${faltan[0]!.nombre}. Intenta otra vez.`);
    }

    /** Anota el plan elegido, o '' si se movió un interruptor a mano. */
    anotarPlan(plan: string): void { if (plan !== this.ajustes.plan) this.#guardarAjustes({ plan }); }

    /** Vuelve a abrir Claude para que tome skills, plugins o agentes cambiados. Si está trabajando, espera a que termine. */
    renovar(): void {
        if (!this.#hijo) return;
        if (this.#ocupado) this.#renovar = true;
        else this.cerrar();
    }

    parar(): boolean {
        const hijo = this.#hijo;
        if (!hijo || !this.trabajando) return false;
        this.#cancelarPendientes(hijo);
        this.#parado = true;
        this.#pedir(hijo, 'interrupt').catch(() => { /* lo cierra el reloj de abajo */ });
        // Si no obedece en 10 segundos, se cierra; la conversación queda guardada.
        const t = setTimeout(() => { if (this.#hijo === hijo && this.trabajando) hijo.kill('SIGTERM'); }, 10_000);
        t.unref();
        return true;
    }

    /** Empieza de cero: Claude olvida la conversación, pero los cambios hechos en la copia no se tocan. */
    nueva(): void {
        this.cerrar();
        this.#sesion = '';
        fs.rmSync(this.#archivoSesion, { force: true });
        this.#eventos = [];
        this.contexto = null;
        this.consumo.nueva();
        fs.writeFileSync(this.#historial, '', { mode: 0o600 });
        this.#anotar('nueva', {});
    }

    cerrar(): void {
        const hijo = this.#hijo;
        if (hijo) { this.#terminar(hijo, ''); hijo.kill('SIGTERM'); }
        clearTimeout(this.#reloj);
    }

    /** Deja a Claude abierto sin mandarle nada (no gasta tokens). */
    #encender(): ChildProcess {
        if (this.#hijo) return this.#hijo;
        const hijo = this.#arrancar();
        this.#dormirLuego();
        return hijo;
    }

    #arrancar(): ChildProcess {
        const [programa, ...previos] = this.#o.programa;
        const { modelo, esfuerzo, modo } = this.ajustes;
        const args = [...previos, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
            '--permission-mode', modo, '--permission-prompt-tool', 'stdio', '--append-system-prompt', this.#o.instrucciones];
        if (modelo !== 'default') args.push('--model', modelo);
        if (esfuerzo) args.push('--effort', esfuerzo);
        if (this.#o.lectura) args.push('--settings', JSON.stringify({ permissions: { ask: siemprePreguntar(this.#o.lectura) } }));
        if (this.#o.mcp) args.push('--mcp-config', JSON.stringify({ mcpServers: this.#o.mcp }));
        for (const d of [this.#o.lectura, this.#o.adjuntos]) if (d) args.push('--add-dir', d);
        if (this.#sesion) args.push('--resume', this.#sesion);
        // Lo que Claude escribe antes de preguntar puede no llegar: las vistas viajan dentro de cada opción.
        const env = { ...entornoLimpio(), CLAUDE_CODE_QUESTION_PREVIEW_FORMAT: 'markdown' };
        const hijo = spawn(programa!, args, { cwd: this.#o.copia, env, stdio: ['pipe', 'pipe', 'pipe'] });
        this.#hijo = hijo;
        this.#errores = '';
        this.#renovar = false;
        hijo.stdin!.on('error', () => { /* se cerró: lo avisa 'close' */ });
        hijo.stderr!.on('data', (b: Buffer) => { this.#errores = (this.#errores + b.toString()).slice(-600); });
        createInterface({ input: hijo.stdout! }).on('line', (l) => {
            if (this.#hijo !== hijo) return;
            let m: unknown;
            try { m = JSON.parse(l); } catch { return; }
            this.#recibir(hijo, OBJETO(m));
        });
        hijo.on('error', (e) => this.#terminar(hijo, e.message));
        hijo.on('close', () => this.#terminar(hijo, this.#errores));
        this.#listo = this.#aprender(hijo).catch((e: unknown) => console.error('taller: no pude leer el catálogo:', e));
        return hijo;
    }

    /** Pregunta a Claude qué trae. La cuenta (`account`) viene ahí mismo: ni se guarda ni se muestra. */
    async #aprender(hijo: ChildProcess): Promise<void> {
        const [i, u] = await Promise.all([this.#pedir(hijo, 'initialize', {}, 40_000), this.#pedir(hijo, 'get_context_usage', {}, 40_000)]);
        const comandos = LISTA(i.commands).map(OBJETO).map((x) => ({ nombre: texto(x.name), descripcion: corto(texto(x.description), 300), pista: corto(texto(x.argumentHint), 80) }));
        const explicado = new Map(comandos.map((x) => [x.nombre, x.descripcion]));
        const skills = LISTA(OBJETO(u.skills).skillFrontmatter).map(OBJETO).map((x) => {
            const nombre = texto(x.name);
            return { nombre, descripcion: explicado.get(nombre) ?? '', origen: texto(x.source), tokens: Number(x.tokens) || 0 };
        });
        const origenes = new Map(LISTA(u.agents).map(OBJETO).map((x) => [texto(x.agentType), texto(x.source)]));
        // Una skill apagada desaparece de la lista de Claude: se conserva para poder encenderla otra vez.
        const vistas = new Set(skills.map((x) => x.nombre));
        this.#catalogo = {
            modelos: LISTA(i.models).map(OBJETO).map((x) => ({ id: texto(x.value), nombre: texto(x.displayName), descripcion: texto(x.description), esfuerzos: LISTA(x.supportedEffortLevels).map(texto) })),
            comandos,
            skills: [...skills, ...this.#catalogo.skills.filter((x) => !vistas.has(x.nombre))],
            agentes: LISTA(i.agents).map(OBJETO).map((x) => ({ nombre: texto(x.name), descripcion: corto(texto(x.description), 300), origen: origenes.get(texto(x.name)) ?? '' })),
        };
        guardarJson(path.join(this.#o.datos, 'catalogo.json'), this.#catalogo);
        this.#leerContexto(u);
    }

    #leerContexto(u: Record<string, unknown>): void {
        if (typeof u.totalTokens === 'number') this.contexto = { usados: u.totalTokens, max: Number(u.maxTokens) || 0, porcentaje: Math.round(Number(u.percentage) || 0) };
        this.#cambio();
    }

    /** Le hace una consulta interna a Claude (no es un mensaje: no gasta tokens). */
    #pedir(hijo: ChildProcess, subtype: string, datos: Record<string, unknown> = {}, ms = 15_000): Promise<Record<string, unknown>> {
        const id = crypto.randomUUID();
        return new Promise((si, no) => {
            const reloj = setTimeout(() => { this.#esperando.delete(id); no(new ErrorHttp(504, 'Claude no contestó a tiempo. Intenta otra vez.')); }, ms);
            reloj.unref();
            this.#esperando.set(id, { si, no, reloj });
            this.#escribir(hijo, { type: 'control_request', request_id: id, request: { subtype, ...datos } });
        });
    }

    #recibir(hijo: ChildProcess, m: Record<string, unknown>): void {
        if (m.type === 'system') this.#sistema(m);
        else if (m.type === 'stream_event') {
            const e = OBJETO(m.event), d = OBJETO(e.delta);
            if (!m.parent_tool_use_id && d.type === 'text_delta' && typeof d.text === 'string') {
                this.#parcial += d.text;
                this.emit('parcial', d.text);
            }
        } else if (m.type === 'assistant') {
            const padre = texto(m.parent_tool_use_id);
            for (const b of LISTA(OBJETO(m.message).content).map(OBJETO)) {
                if (b.type === 'text' && !padre && texto(b.text).trim()) {
                    this.#parcial = '';
                    this.#hablo = true;
                    this.#anotar('claude', { texto: this.#mostrar(texto(b.text)) });
                } else if (b.type === 'tool_use') {
                    const nombre = String(b.name);
                    if (!padre) this.#herramientas.set(String(b.id), nombre);
                    // Las preguntas y los planes salen con sus propios botones.
                    if (nombre !== 'AskUserQuestion' && nombre !== 'ExitPlanMode') this.#anotar('accion', { id: String(b.id), ...(padre && { padre }), ...this.#describir(nombre, b.input) });
                }
            }
        } else if (m.type === 'user' && !m.parent_tool_use_id) this.#resultados(OBJETO(m.message).content);
        else if (m.type === 'control_request') this.#pedido(hijo, m);
        else if (m.type === 'control_response') {
            const r = OBJETO(m.response), id = texto(r.request_id), e = this.#esperando.get(id);
            if (!e) return;
            this.#esperando.delete(id);
            clearTimeout(e.reloj);
            if (r.subtype === 'success') e.si(OBJETO(r.response)); else e.no(new ErrorHttp(502, corto(texto(r.error) || 'Claude no pudo hacerlo', 300)));
        } else if (m.type === 'control_cancel_request') {
            const id = String(m.request_id);
            if (this.#pendientes.delete(id)) this.#anotar('permiso_respuesta', { id, si: false });
        } else if (m.type === 'rate_limit_event') {
            const v = OBJETO(OBJETO(m.rate_limit_info).unifiedWindows);
            const leer = (x: unknown) => { const i = OBJETO(x); return typeof i.utilization === 'number' ? { porcentaje: Math.round(i.utilization * 100), vuelve: Number(i.resetsAt) || 0 } : null; };
            this.uso = leer(v.five_hour) ?? this.uso;
            this.semana = leer(v.seven_day) ?? this.semana;
            try { guardarJson(path.join(this.#o.datos, 'limites.json'), { uso: this.uso, semana: this.semana }); } catch { /* se vuelve a guardar con la próxima respuesta */ }
            this.#cambio();
        } else if (m.type === 'result') this.#resultado(hijo, m);
    }

    #sistema(m: Record<string, unknown>): void {
        if (m.subtype === 'init') {
            // También llega cuando Claude sigue solo: por un mensaje en espera o un trabajo de fondo que terminó.
            if (!this.#ocupado) { this.#ocupado = true; this.#inicio = Date.now(); clearTimeout(this.#reloj); this.#cambio(); }
            if (typeof m.session_id === 'string' && m.session_id !== this.#sesion) {
                this.#sesion = m.session_id;
                fs.writeFileSync(this.#archivoSesion, this.#sesion, { mode: 0o600 });
            }
        } else if (m.subtype === 'status' && MODOS.some((x) => x === m.permissionMode) && m.permissionMode !== this.ajustes.modo) this.#guardarAjustes({ modo: String(m.permissionMode) });
        else if (m.subtype === 'compact_boundary') this.#anotar('aviso', { texto: 'Claude resumió lo anterior para tener más espacio.' });
    }

    #resultados(contenido: unknown): void {
        for (const b of LISTA(contenido).map(OBJETO)) {
            if (b.type !== 'tool_result') continue;
            const id = String(b.tool_use_id), nombre = this.#herramientas.get(id) ?? '';
            if (nombre === 'AskUserQuestion' || nombre === 'ExitPlanMode') continue;
            const salida = typeof b.content === 'string' ? b.content : LISTA(b.content).map((x) => texto(OBJETO(x).text)).filter(Boolean).join('\n');
            const error = b.is_error === true;
            // De un archivo leído o editado basta saber que salió bien: el cambio ya se mostró.
            const callar = !error && ['Read', 'Edit', 'Write', 'NotebookEdit', 'TodoWrite'].includes(nombre);
            this.#anotar('resultado', { id, error, salida: callar ? '' : puntas(salida.trim(), 1200) });
        }
    }

    #resultado(hijo: ChildProcess, m: Record<string, unknown>): void {
        this.#ocupado = false;
        this.#parcial = '';
        this.#herramientas.clear();
        if (m.is_error) this.#anotar('error', { texto: this.#parado ? 'Detenido.' : corto(String(m.result ?? 'Claude no pudo terminar.'), 600) });
        else if (!this.#hablo && texto(m.result).trim()) this.#anotar('claude', { texto: this.#mostrar(texto(m.result)) });
        this.#hablo = false;
        const tokens = this.consumo.anotar(this.#sesion, m.modelUsage);
        if (tokens.entrada + tokens.salida + tokens.cache) this.#anotar('turno', { segundos: Math.round((Date.now() - this.#inicio) / 1000), tokens });
        this.#cambio();
        this.#dormirLuego();
        this.#pedir(hijo, 'get_context_usage').then((u) => this.#leerContexto(u), () => { /* es solo un adorno */ }).finally(() => {
            if (this.#renovar && !this.#ocupado && this.#hijo === hijo) this.cerrar();
        });
    }

    #pedido(hijo: ChildProcess, m: Record<string, unknown>): void {
        const r = OBJETO(m.request), id = String(m.request_id), nombre = String(r.tool_name);
        if (r.subtype !== 'can_use_tool') {
            this.#escribir(hijo, { type: 'control_response', response: { subtype: 'error', request_id: id, error: 'No disponible' } });
            return;
        }
        const reglas = reglasDe(r.permission_suggestions);
        const p: Pendiente = { id, nombre, entrada: r.input, reglas };
        if (edicionLibre(this.#o.copia, nombre, r.input)) return this.#decidir(hijo, p, true);
        const e = OBJETO(r.input);
        if (nombre === 'AskUserQuestion') {
            // Las vistas de las opciones salen en el chat, antes de la pregunta.
            const vistas = LISTA(e.questions).flatMap((q) => LISTA(OBJETO(q).options)).map(OBJETO).filter((x) => texto(x.preview).trim());
            if (vistas.length) this.#anotar('claude', { texto: vistas.map((x) => { const v = texto(x.preview); return `**${texto(x.label)}**\n${this.#mostrar(/```|!\[/.test(v) ? v : `\`\`\`\n${v}\n\`\`\``)}`; }).join('\n') });
        }
        this.#pendientes.set(id, p);
        if (nombre === 'AskUserQuestion') {
            const preguntas = LISTA(e.questions).map(OBJETO).map((q) => ({
                pregunta: texto(q.question), tema: texto(q.header), varias: q.multiSelect === true,
                opciones: LISTA(q.options).map(OBJETO).map((x) => ({ nombre: texto(x.label), explica: texto(x.description) })),
            }));
            this.#anotar('pregunta', { id, preguntas });
        } else if (nombre === 'ExitPlanMode') this.#anotar('plan', { id, texto: this.#mostrar(corto(texto(e.plan), 40_000)) });
        else this.#anotar('permiso', { id, ...this.#describir(nombre, r.input, 20_000), siempre: corto(reglas.map((x) => x.ruleContent).join('\n'), 1000) });
        this.#cambio();
    }

    #decidir(hijo: ChildProcess, p: Pendiente, si: boolean, recordar?: Regla[]): void {
        const no = p.nombre === 'AskUserQuestion' ? 'El Owner prefirió no contestar. Espera a que escriba.'
            : p.nombre === 'ExitPlanMode' ? 'El Owner no aprobó el plan. Pregúntale qué quiere cambiar.' : 'El Owner lo rechazó. No lo intentes de otra forma: pregúntale.';
        const response = si ? { behavior: 'allow', updatedInput: p.entrada, ...(recordar && { updatedPermissions: [{ type: 'addRules', rules: recordar, behavior: 'allow', destination: 'localSettings' }] }) } : { behavior: 'deny', message: no };
        this.#escribir(hijo, { type: 'control_response', response: { subtype: 'success', request_id: p.id, response } });
    }

    /** Lo que ve el Owner. En un permiso, el detalle es lo que de verdad se ejecutará; si se corta, se dice. */
    #describir(nombre: string, entrada: unknown, max = 3000): { herramienta: string; titulo: string; detalle: string; cambio: string; cortado: boolean } {
        const e = OBJETO(entrada);
        const ruta = texto(e.file_path ?? e.notebook_path);
        const cambio = cambioDe(nombre, e);
        // Todo lo que no se muestre de otra forma sale completo: nada queda escondido.
        let detalle = nombre === 'Bash' && typeof e.command === 'string' ? e.command + (e.run_in_background === true ? '\n(sigue de fondo)' : '')
            : nombre === 'TodoWrite' ? LISTA(e.todos).map(OBJETO).map((x) => `${x.status === 'completed' ? '✓' : x.status === 'in_progress' ? '▸' : '·'} ${texto(x.content)}`).join('\n')
                : ruta && (cambio || nombre === 'Read') ? ruta : JSON.stringify(entrada, null, 1) ?? '';
        const cortado = detalle.length > max || cambio.length > max;
        detalle = corto(detalle, max);
        return { herramienta: nombre, titulo: corto(texto(e.description), 200), detalle, cambio: corto(cambio, max), cortado };
    }

    #terminar(hijo: ChildProcess, motivo: string): void {
        if (this.#hijo !== hijo) return;
        this.#hijo = null;
        const cortado = this.#ocupado;
        this.#ocupado = false;
        this.#hablo = false;
        this.#renovar = false;
        this.#parcial = '';
        this.#herramientas.clear();
        for (const e of this.#esperando.values()) { clearTimeout(e.reloj); e.no(new ErrorHttp(503, 'Claude se cerró. Intenta otra vez.')); }
        this.#esperando.clear();
        for (const id of this.#pendientes.keys()) this.#anotar('permiso_respuesta', { id, si: false });
        this.#pendientes.clear();
        if (cortado) this.#anotar('error', { texto: `Claude se detuvo antes de terminar. Escribe "sigue" para continuar.${motivo ? `\n${corto(motivo.trim(), 300)}` : ''}` });
        this.#cambio();
    }

    #cancelarPendientes(hijo: ChildProcess): void {
        for (const p of this.#pendientes.values()) {
            this.#anotar('permiso_respuesta', { id: p.id, si: false });
            this.#decidir(hijo, p, false);
        }
        this.#pendientes.clear();
    }

    #dormirLuego(): void {
        clearTimeout(this.#reloj);
        this.#reloj = setTimeout(() => { if (!this.trabajando) this.cerrar(); }, this.#o.inactivoMs ?? 20 * 60_000);
        this.#reloj.unref();
    }

    #escribir(hijo: ChildProcess, m: unknown): void { if (hijo.stdin?.writable) hijo.stdin.write(`${JSON.stringify(m)}\n`); }
    #cambio(): void { this.emit('estado'); }
    #mostrar(t: string): string { return this.#o.mostrar?.(t) ?? t; }
    #guardarAjustes(a: Partial<Ajustes>): void {
        this.ajustes = { ...this.ajustes, ...a };
        guardarJson(path.join(this.#o.datos, 'ajustes.json'), this.ajustes);
        this.#cambio();
    }

    #anotar(tipo: string, datos: Record<string, unknown>): void {
        const e: Evento = { ...datos, n: ++this.#n, t: Date.now(), tipo };
        this.#eventos.push(e);
        const max = this.#o.maxEventos ?? 600;
        try {
            if (this.#eventos.length > max * 1.5) { this.#eventos = this.#eventos.slice(-max); this.#reescribir(); }
            else fs.appendFileSync(this.#historial, `${JSON.stringify(e)}\n`, { mode: 0o600 });
        } catch (x) { console.error('taller: no pude guardar el historial:', x); } // disco lleno: el chat sigue
        this.emit('evento', e);
    }

    #cargar(): void {
        if (!fs.existsSync(this.#historial)) { this.#n = Date.now(); return; }
        for (const l of fs.readFileSync(this.#historial, 'utf8').split('\n')) {
            try { const e = JSON.parse(l) as Evento; if (typeof e.n === 'number') this.#eventos.push(e); } catch { /* línea a medias por un corte */ }
        }
        // Los números nunca se repiten, ni después de borrar el historial.
        this.#n = Math.max(Date.now(), this.#eventos.at(-1)?.n ?? 0);
        this.#reescribir();
        const resueltos = new Set(this.#eventos.filter((e) => e.tipo === 'permiso_respuesta').map((e) => e.id));
        for (const e of this.#eventos.filter((x) => ['permiso', 'pregunta', 'plan'].includes(x.tipo) && !resueltos.has(x.id))) this.#anotar('permiso_respuesta', { id: e.id, si: false });
    }

    #reescribir(): void {
        const tmp = `${this.#historial}.tmp`;
        fs.writeFileSync(tmp, this.#eventos.map((e) => `${JSON.stringify(e)}\n`).join(''), { mode: 0o600 });
        fs.renameSync(tmp, this.#historial);
    }
}
