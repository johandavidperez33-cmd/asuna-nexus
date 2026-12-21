// Aspecto de los mensajes: un solo lugar para que TODOS los comandos se vean iguales.
// Solo usa formato que WhatsApp entiende (*negrita*, _cursiva_, > cita).

const SECCION: Record<string, string> = {
    'Admins del grupo': '🛡️ *Admins*', Owner: '👑 *Owner*', 'Sub-bots': '🤖 *Sub-Bots*',
    'Perfil y economía': '💰 *Economía*', 'Minijuegos de dinero': '🎰 *Casino*', 'Piedra, papel o tijera': '✊ *Piedra, papel o tijera*',
    'Juegos de grupo': '🎮 *Juegos*', Diversión: '🎉 *Diversión*', 'Waifus y nekos': '🌸 *Waifus*', 'Colección Pokémon': '⚡ *Pokémon*',
    'Dragon Ball Z': '🐉 *Dragon Ball Z*', 'Social y comunidad': '💞 *Social*', 'Interacciones con GIF': '💫 *Interacción*',
    'Interacciones +18': '🔞 *+18*', Descargas: '📥 *Descargas*', 'Stickers e imágenes': '🎨 *Stickers*',
    'Inteligencia artificial': '🧠 *IA*', 'Internet y deportes': '🌐 *Internet*', Herramientas: '🧰 *Herramientas*',
};

/** Ya trae su propio marco (menú, bienvenida, código de sub-bot…). */
const CON_MARCO = /━━|『|╭|╰|╔|┏/;

/**
 * - Una línea: título pequeño y el texto como cita.
 * - Varias líneas: título, contenido intacto y pie. Si la primera línea ya era un título, se usa esa.
 */
export function decorar(texto: string, categoria: string, pie = ''): string {
    const t = texto.trim();
    if (!t || CON_MARCO.test(t) || !/[\p{L}\p{N}]/u.test(t)) return texto;
    const seccion = SECCION[categoria] ?? '🌹 *Asuna*';
    if (!t.includes('\n')) return `✦ 『 ${seccion} 』\n${t.startsWith('>') ? t : '> ' + t}`;
    const corte = t.indexOf('\n\n');
    const primera = corte > 0 ? t.slice(0, corte) : '';
    const esTitulo = !!primera && !primera.includes('\n') && primera.includes('*') && primera.length <= 48 && !primera.startsWith('>');
    return `✦ ━━ 『 ${esTitulo ? primera : seccion} 』 ━━ ✦\n\n${esTitulo ? t.slice(corte + 2).trimStart() : t}${pie ? `\n\n> 🌹 _${pie}_` : ''}`;
}
