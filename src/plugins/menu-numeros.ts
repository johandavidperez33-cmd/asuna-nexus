// Lo que comparten el menú y el motor de mensajes para reconocer "respondió el menú con un número".

/** Texto que solo lleva el menú (y sus secciones). El primero es el del diseño anterior: esos menús siguen en los chats. */
export const MARCA_MENU = /◈ ──── \*MENÚ PRINCIPAL\* ──── ◈|¿A qué salón deseas entrar\?|\*\S{1,3}menu\* para volver/;
export const TITULO_MENU = '🌹 *¿A qué salón deseas entrar?*';
export const MAX_SECCIONES = 13;

/** "4", "04", "4.", "4️⃣" o "🔟" -> "4". Vacío si no es una opción del menú. */
export function numeroDeMenu(texto: string): string {
    const t = texto.trim().replace('🔟', '10').replace(/[\uFE0F\u20E3\u200B-\u200F\u2060]/g, '').replace(/[.)\-]$/, '').trim();
    if (!/^\d{1,2}$/.test(t)) return '';
    const n = Number(t);
    return n >= 1 && n <= MAX_SECCIONES ? String(n) : '';
}
