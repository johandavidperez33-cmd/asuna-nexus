// Ajustes del bot que el Owner cambia desde la app (sin tocar el servidor).
// Cada ajuste se declara UNA vez aquí con su sección, tipo, valor por defecto y límites.
// La app pide este catálogo y dibuja sola las secciones: agregar un ajuste aquí lo hace aparecer en la app.
// Los valores se guardan en la tabla `ajustes` de la base (clave "cfg.<id>").

import type { Almacen } from '../storage/db.ts';

export type TipoAjuste = 'bool' | 'texto' | 'textoLargo' | 'numero' | 'secreto' | 'opcion';

export interface DefAjuste {
    id: string;
    seccion: string;
    titulo: string;
    ayuda: string;
    tipo: TipoAjuste;
    defecto: boolean | string | number;
    min?: number;
    max?: number;
    opciones?: string[];
    /** Máximo de caracteres para textos. */
    largo?: number;
}

export const CATALOGO: DefAjuste[] = [
    // General
    { id: 'general.nombre', seccion: '⚙️ General', titulo: 'Nombre del bot', ayuda: 'Sale en el menú y en los mensajes.', tipo: 'texto', defecto: 'Asuna Nexus', largo: 40 },
    { id: 'general.prefijos', seccion: '⚙️ General', titulo: 'Prefijos', ayuda: 'Separados por coma. Ej: #,.,!', tipo: 'texto', defecto: '#,.,!', largo: 20 },
    { id: 'general.privado', seccion: '⚙️ General', titulo: 'Responder en privado', ayuda: 'Si se apaga, solo responde en grupos (al Owner siempre).', tipo: 'bool', defecto: true },
    { id: 'general.antiPriv', seccion: '⚙️ General', titulo: 'Anti privado (comandos)', ayuda: 'Si alguien que no es Owner te manda un COMANDO por privado, el bot le advierte y, a la 3.ª vez, lo bloquea. (Por privado WhatsApp no deja borrar su mensaje.) Para desbloquear: Usuarios en la app.', tipo: 'bool', defecto: false },
    { id: 'general.limite', seccion: '⚙️ General', titulo: 'Comandos por persona (cada 10 s)', ayuda: 'Frena el spam.', tipo: 'numero', defecto: 8, min: 1, max: 60 },
    { id: 'general.retrasoMin', seccion: '⏱️ Tiempo de respuesta', titulo: 'Espera mínima (milisegundos)', ayuda: '1000 = 1 segundo. 0 = responde al instante.', tipo: 'numero', defecto: 0, min: 0, max: 15000 },
    { id: 'general.retrasoMax', seccion: '⏱️ Tiempo de respuesta', titulo: 'Espera máxima (milisegundos)', ayuda: 'El bot espera un tiempo al azar entre la mínima y la máxima. A ti (Owner) te responde al instante.', tipo: 'numero', defecto: 0, min: 0, max: 15000 },
    { id: 'general.escribiendo', seccion: '⏱️ Tiempo de respuesta', titulo: 'Mostrar "escribiendo…"', ayuda: 'Mientras espera, sale "escribiendo…" en el chat.', tipo: 'bool', defecto: true },
    // Menú
    { id: 'general.decorado', seccion: '⚙️ General', titulo: 'Mensajes decorados', ayuda: 'Pone título y pie bonitos a las respuestas.', tipo: 'bool', defecto: true },
    { id: 'menu.banner', seccion: '📋 Menú', titulo: 'Mostrar banner', ayuda: 'La imagen de arriba del menú.', tipo: 'bool', defecto: true },
    { id: 'menu.bannerSalones', seccion: '📋 Menú', titulo: 'Foto en cada salón', ayuda: 'Muestra una foto morado neón al abrir cada salón del menú.', tipo: 'bool', defecto: true },
    { id: 'menu.pais', seccion: '📋 Menú', titulo: 'País', ayuda: 'Texto de la línea País.', tipo: 'texto', defecto: '🇨🇴 Colombia', largo: 40 },
    { id: 'menu.pie', seccion: '📋 Menú', titulo: 'Pie del menú', ayuda: 'Texto final del menú.', tipo: 'texto', defecto: 'Asuna Nexus 2.0', largo: 40 },
    // IA
    { id: 'ia.activa', seccion: '🧠 Inteligencia artificial', titulo: 'IA encendida', ayuda: 'Apaga #ia, #resumen, #roast, #historia.', tipo: 'bool', defecto: true },
    { id: 'ia.proveedor', seccion: '🧠 Inteligencia artificial', titulo: 'Proveedor', ayuda: 'Qué IA usar. "personalizado" = cualquier API compatible con OpenAI (pon la dirección abajo).', tipo: 'opcion', defecto: 'claude', opciones: ['claude', 'openai', 'gemini', 'deepseek', 'groq', 'openrouter', 'mistral', 'xai', 'personalizado'] },
    { id: 'ia.clave', seccion: '🧠 Inteligencia artificial', titulo: 'Clave de la IA principal (API key)', ayuda: 'La del proveedor elegido arriba. No se vuelve a mostrar.', tipo: 'secreto', defecto: '', largo: 300 },
    { id: 'ia.modelo', seccion: '🧠 Inteligencia artificial', titulo: 'Modelo', ayuda: 'Vacío = el de fábrica del proveedor. Ej: claude-haiku-5-5, gpt-4o-mini, gemini-flash-latest.', tipo: 'texto', defecto: '', largo: 100 },
    { id: 'ia.url', seccion: '🧠 Inteligencia artificial', titulo: 'Dirección de la API (solo personalizado)', ayuda: 'Ej: https://mi-servidor.com/v1 (Ollama, LM Studio, otro).', tipo: 'texto', defecto: '', largo: 200 },
    { id: 'ia.orden', seccion: '🧠 Inteligencia artificial', titulo: 'IA de respaldo: orden', ayuda: 'Si la principal falla, prueba estas en este orden (las que tengan clave abajo). Ej: gemini,groq,openrouter', tipo: 'texto', defecto: 'gemini,groq,openrouter,mistral,deepseek,openai,xai,claude', largo: 120 },
    { id: 'ia.clave.gemini', seccion: '🧠 Inteligencia artificial', titulo: 'Respaldo: clave de Gemini', ayuda: 'Opcional. Se usa si las anteriores fallan.', tipo: 'secreto', defecto: '', largo: 300 },
    { id: 'ia.clave.groq', seccion: '🧠 Inteligencia artificial', titulo: 'Respaldo: clave de Groq', ayuda: 'Opcional. Se usa si las anteriores fallan.', tipo: 'secreto', defecto: '', largo: 300 },
    { id: 'ia.clave.openrouter', seccion: '🧠 Inteligencia artificial', titulo: 'Respaldo: clave de OpenRouter', ayuda: 'Opcional. Se usa si las anteriores fallan.', tipo: 'secreto', defecto: '', largo: 300 },
    { id: 'ia.clave.mistral', seccion: '🧠 Inteligencia artificial', titulo: 'Respaldo: clave de Mistral', ayuda: 'Opcional. Se usa si las anteriores fallan.', tipo: 'secreto', defecto: '', largo: 300 },
    { id: 'ia.clave.deepseek', seccion: '🧠 Inteligencia artificial', titulo: 'Respaldo: clave de DeepSeek', ayuda: 'Opcional. Se usa si las anteriores fallan.', tipo: 'secreto', defecto: '', largo: 300 },
    { id: 'ia.clave.openai', seccion: '🧠 Inteligencia artificial', titulo: 'Respaldo: clave de OpenAI', ayuda: 'Opcional. Se usa si las anteriores fallan.', tipo: 'secreto', defecto: '', largo: 300 },
    { id: 'ia.clave.xai', seccion: '🧠 Inteligencia artificial', titulo: 'Respaldo: clave de xAI (Grok)', ayuda: 'Opcional. Se usa si las anteriores fallan.', tipo: 'secreto', defecto: '', largo: 300 },
    { id: 'ia.clave.claude', seccion: '🧠 Inteligencia artificial', titulo: 'Respaldo: clave de Claude', ayuda: 'Opcional. Se usa si las anteriores fallan.', tipo: 'secreto', defecto: '', largo: 300 },
    { id: 'ia.personalidad', seccion: '🧠 Inteligencia artificial', titulo: 'Personalidad', ayuda: 'Cómo habla Asuna.', tipo: 'textoLargo', defecto: '', largo: 2000 },
    { id: 'ia.largo', seccion: '🧠 Inteligencia artificial', titulo: 'Largo máximo de respuesta (tokens)', ayuda: 'Más = respuestas más largas y más caras.', tipo: 'numero', defecto: 1024, min: 128, max: 4096 },
    // Descargas
    { id: 'descargas.activas', seccion: '📥 Descargas', titulo: 'Descargas encendidas', ayuda: 'Apaga #play, #video, #dl…', tipo: 'bool', defecto: true },
    { id: 'descargas.caratula', seccion: '📥 Descargas', titulo: 'Carátula en la música', ayuda: 'Manda la portada antes del audio.', tipo: 'bool', defecto: true },
    { id: 'descargas.cookies', seccion: '📥 Descargas', titulo: 'Cookies de YouTube', ayuda: 'Si #play falla por "confirma que no eres un bot": pega aquí el archivo cookies.txt (formato Netscape) de una cuenta de YouTube. Usa una cuenta secundaria. Vacío = sin cookies.', tipo: 'secreto', defecto: '', largo: 200_000 },
    { id: 'descargas.maxMinutos', seccion: '📥 Descargas', titulo: 'Duración máxima (minutos)', ayuda: 'Más largo se rechaza. Lo largo tarda más en llegar, pero no frena al resto del bot.', tipo: 'numero', defecto: 90, min: 1, max: 240 },
    // Sub-bots
    { id: 'subbots.soloGrupos', seccion: '🤖 Sub-bots', titulo: '#code solo en grupos elegidos', ayuda: 'Encendido: #code solo funciona en los grupos que marques con 🤖 en Admin → Grupos.', tipo: 'bool', defecto: false },
    { id: 'subbots.pagina', seccion: '🤖 Sub-bots', titulo: 'Vincular desde la página web', ayuda: 'Cualquiera puede vincular SU número en asunabot.com/vincular, aunque #code sea solo en grupos elegidos.', tipo: 'bool', defecto: true },
    { id: 'subbots.pausa', seccion: '🤖 Sub-bots', titulo: 'Pausar TODOS los sub-bots', ayuda: 'Siguen conectados pero no responden (a ti sí). El principal sigue normal.', tipo: 'bool', defecto: false },
    { id: 'subbots.calladoConPrincipal', seccion: '🤖 Sub-bots', titulo: 'Callar sub-bots donde está Asuna', ayuda: 'Encendido: los sub-bots no responden en los grupos donde también está el bot principal (evita respuestas dobles). En sus propios grupos siguen normal.', tipo: 'bool', defecto: false },
    { id: 'subbots.diasInactivo', seccion: '🤖 Sub-bots', titulo: 'Borrar sub-bots inactivos (días)', ayuda: 'Si un sub-bot pasa tantos días sin activarse o sin conectarse, se borra solo. El dinero de la persona no se toca. 0 = nunca.', tipo: 'numero', defecto: 10, min: 0, max: 365 },
    // GIF
    { id: 'gif.activos', seccion: '🎞️ GIF y juegos', titulo: 'GIF animados', ayuda: 'En reacciones y juegos. Apagado = solo texto (más rápido).', tipo: 'bool', defecto: true },
];

const POR_ID = new Map(CATALOGO.map((d) => [d.id, d]));
let actual: Ajustes | null = null;

/** Lee un ajuste (o su valor por defecto si el bot aún no arrancó, p. ej. en pruebas sueltas). */
export function ajuste<T extends boolean | string | number>(id: string): T {
    if (actual) return actual.leer(id) as T;
    return POR_ID.get(id)!.defecto as T;
}

export class Ajustes {
    #db: Almacen;
    #cache = new Map<string, boolean | string | number>();
    #oyentes: ((ids: string[]) => void)[] = [];

    constructor(db: Almacen) {
        this.#db = db;
        for (const d of CATALOGO) this.#cache.set(d.id, db.ajuste('cfg.' + d.id, d.defecto));
        actual = this;
    }

    leer(id: string): boolean | string | number {
        const d = POR_ID.get(id);
        if (!d) throw new Error(`Ajuste desconocido: ${id}`);
        return this.#cache.get(id) ?? d.defecto;
    }

    /** Relee la base (otro proceso pudo cambiar algo) y avisa solo si hubo cambios. */
    recargar(): void {
        const ids: string[] = [];
        for (const d of CATALOGO) {
            const v = this.#db.ajuste('cfg.' + d.id, d.defecto);
            if (v !== this.#cache.get(d.id)) { this.#cache.set(d.id, v); ids.push(d.id); }
        }
        if (ids.length) for (const f of this.#oyentes) f(ids);
    }

    alCambiar(fn: (ids: string[]) => void): void { this.#oyentes.push(fn); }

    /** Catálogo + valores para la app. Los secretos nunca salen: solo si están puestos. */
    paraApp(): { secciones: string[]; ajustes: (DefAjuste & { valor: unknown; puesto?: boolean })[] } {
        const ajustes = CATALOGO.map((d) => {
            const v = this.leer(d.id);
            return d.tipo === 'secreto' ? { ...d, defecto: '', valor: '', puesto: !!v } : { ...d, valor: v };
        });
        return { secciones: [...new Set(CATALOGO.map((d) => d.seccion))], ajustes };
    }

    /** Valida y guarda. Devuelve el error del primer valor inválido (y no guarda nada). */
    cambiar(cambios: Record<string, unknown>): { ok: true; ids: string[] } | { ok: false; error: string } {
        const limpios: [string, boolean | string | number][] = [];
        for (const [id, v] of Object.entries(cambios)) {
            const d = POR_ID.get(id);
            if (!d) return { ok: false, error: `Ajuste desconocido: ${id}` };
            const r = validar(d, v);
            if (typeof r === 'object') return { ok: false, error: `${d.titulo}: ${r.error}` };
            limpios.push([id, r]);
        }
        for (const [id, v] of limpios) { this.#cache.set(id, v); this.#db.guardarAjuste('cfg.' + id, v); }
        const ids = limpios.map(([id]) => id);
        for (const f of this.#oyentes) f(ids);
        return { ok: true, ids };
    }
}

function validar(d: DefAjuste, v: unknown): boolean | string | number | { error: string } {
    switch (d.tipo) {
        case 'bool':
            return typeof v === 'boolean' ? v : { error: 'debe ser sí o no' };
        case 'numero': {
            const n = typeof v === 'number' ? v : Number(v);
            if (!Number.isFinite(n)) return { error: 'debe ser un número' };
            if ((d.min !== undefined && n < d.min) || (d.max !== undefined && n > d.max)) return { error: `debe estar entre ${d.min} y ${d.max}` };
            return Math.round(n);
        }
        case 'opcion':
            return typeof v === 'string' && d.opciones!.includes(v) ? v : { error: 'opción no válida' };
        default: {
            if (typeof v !== 'string') return { error: 'debe ser texto' };
            const t = v.replace(/\r/g, '').trim();
            if (t.length > (d.largo ?? 200)) return { error: `máximo ${d.largo} caracteres` };
            if (d.id === 'ia.url' && t && !/^https?:\/\/[^\s]+$/.test(t)) return { error: 'debe empezar con https://' };
            if (d.id === 'descargas.cookies' && t && !(/\t/.test(t) && /youtube\.com/.test(t))) return { error: 'no parece un cookies.txt de YouTube (formato Netscape, con youtube.com)' };
            if (d.id === 'ia.orden') {
                const l = t.toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
                const ok = ['claude', 'gemini', 'groq', 'openrouter', 'mistral', 'deepseek', 'openai', 'xai'];
                if (l.some((x) => !ok.includes(x))) return { error: `solo: ${ok.join(', ')}` };
                return [...new Set(l)].join(',');
            }
            if (d.id === 'general.prefijos') {
                const l = t.split(',').map((x) => x.trim()).filter(Boolean);
                if (!l.length || l.length > 5 || l.some((x) => x.length > 3)) return { error: 'de 1 a 5 prefijos de máximo 3 letras' };
                return l.join(',');
            }
            return t;
        }
    }
}
