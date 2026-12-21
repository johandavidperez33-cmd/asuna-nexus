// Protección de grupos: qué se puede prohibir desde la app y cómo se reconoce en un mensaje.
// Se guarda en los ajustes del grupo con la clave "anti.<id>" (los links, con la de siempre: "antilink").

export const PROTECCIONES = {
    links: { que: 'los *links*', icono: '🔗' },
    spam: { que: 'el *spam*', icono: '🌀' },
    imagenes: { que: 'las *imágenes*', icono: '🖼️' },
    videos: { que: 'los *videos*', icono: '🎬' },
    stickers: { que: 'los *stickers*', icono: '🎭' },
    audios: { que: 'los *audios*', icono: '🎙️' },
    documentos: { que: 'los *archivos*', icono: '📄' },
    contactos: { que: 'los *contactos*', icono: '👤' },
} as const;
export type Proteccion = keyof typeof PROTECCIONES;
/** Lo que la app puede cambiar: cada protección y si a la 3.ª advertencia se saca a la persona. */
export const CLAVES_PROTECCION = [...Object.keys(PROTECCIONES), 'expulsar'] as (Proteccion | 'expulsar')[];

export const claveAjuste = (p: Proteccion | 'expulsar') => (p === 'links' ? 'antilink' : 'anti.' + p);

export function leerProteccion(ajustes: Record<string, unknown>): Record<string, boolean> {
    return Object.fromEntries(CLAVES_PROTECCION.map((p) => [p, !!ajustes[claveAjuste(p)]]));
}

const LINK_WA = /(?:chat\.whatsapp\.com|wa\.me|whatsapp\.com\/channel)\/\S/i;
// Con http/www, dominios conocidos, o cualquier dominio corto seguido de "/algo". Un correo no es un link.
const LINK = /https?:\/\/\S|\bwww\.\S+\.\S|(?<![@\w.-])(?:[a-z0-9-]+\.)+(?:com|net|org|info|xyz|shop|store|site|online|website|link|club|app)(?![\w-]|\.\w)|(?<![@\w.-])(?:[a-z0-9-]+\.)+[a-z]{2,10}\/\S/i;
export const tieneLink = (t: string) => LINK.test(t);
export const linkDeWhatsApp = (t: string) => LINK_WA.test(t);

const TIPO: Record<string, Proteccion> = {
    imageMessage: 'imagenes', videoMessage: 'videos', ptvMessage: 'videos', stickerMessage: 'stickers', lottieStickerMessage: 'stickers',
    audioMessage: 'audios', documentMessage: 'documentos', contactMessage: 'contactos', contactsArrayMessage: 'contactos',
};

/** Qué clase de contenido trae el mensaje (sin contar lo que cita). */
export function tipoDe(m: Record<string, any> | null | undefined): Proteccion | null {
    if (!m) return null;
    const interior = m.ephemeralMessage?.message ?? m.viewOnceMessage?.message ?? m.viewOnceMessageV2?.message
        ?? m.viewOnceMessageV2Extension?.message ?? m.documentWithCaptionMessage?.message;
    if (interior) return tipoDe(interior);
    for (const k of Object.keys(TIPO)) if (m[k]) return TIPO[k]!;
    return null;
}

export interface Ritmo { t: number[]; texto: string; veces: number; desde: number }
const VENTANA_MS = 10_000, MAX_SEGUIDOS = 7, MAX_IGUALES = 4, IGUALES_MS = 30_000;

/** Anota un mensaje de esa persona y dice si ya es spam: 7 en 10 s, o el mismo texto 4 veces en 30 s. */
export function esSpam(r: Ritmo, texto: string, ahora = Date.now()): boolean {
    r.t = [...r.t.filter((x) => ahora - x < VENTANA_MS), ahora].slice(-MAX_SEGUIDOS);
    const limpio = texto.trim().toLowerCase().slice(0, 200);
    if (limpio && limpio === r.texto && ahora - r.desde < IGUALES_MS) r.veces++;
    else { r.texto = limpio; r.veces = 1; r.desde = ahora; }
    return r.t.length >= MAX_SEGUIDOS || (!!limpio && r.veces >= MAX_IGUALES);
}
