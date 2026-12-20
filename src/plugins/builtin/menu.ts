import { readFile } from 'node:fs/promises';
import type { Contexto } from '../runtime.ts';

const quitarTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const BANNER = new URL('../../../assets/banner.jpg', import.meta.url);
let banner: Buffer | null | undefined;

/** Secciones del menú principal: número → emoji, nombre, descripción y categorías que agrupa. */
const SECCIONES: { e: string; n: string; d: string; cats: string[]; owner?: boolean }[] = [
    { e: '👑', n: 'Owner', d: 'Panel y control del bot.', cats: ['Owner'], owner: true },
    { e: '🤖', n: 'Sub-Bots', d: 'Crea y administra sub-bots.', cats: ['Sub-bots'] },
    { e: '💰', n: 'Economía', d: 'Perfil, banco y casino.', cats: ['Perfil y economía', 'Minijuegos de dinero'] },
    { e: '🎮', n: 'Juegos', d: 'Diviértete con mini juegos.', cats: ['Juegos de grupo', 'Piedra, papel o tijera'] },
    { e: '🃏', n: 'Colecciones', d: 'Waifus, Pokémon y Dragon Ball.', cats: ['Waifus y nekos', 'Colección Pokémon', 'Dragon Ball Z'] },
    { e: '💞', n: 'Social', d: 'Interacciones y comunidad.', cats: ['Interacciones con GIF', 'Social y comunidad'] },
    { e: '📥', n: 'Descargas y Stickers', d: 'Música, videos y stickers.', cats: ['Multimedia'] },
    { e: '⚙️', n: 'Herramientas e IA', d: 'Utilidades, IA y extras.', cats: ['Utilidades'] },
];

const fecha = () => {
    const f = new Date(Date.now() - 5 * 3600_000); // hora de Colombia
    const h = f.getUTCHours(), m = String(f.getUTCMinutes()).padStart(2, '0');
    const hora = `${h % 12 || 12}:${m} ${h < 12 ? 'a. m.' : 'p. m.'}`;
    const dia = `${String(f.getUTCDate()).padStart(2, '0')}/${String(f.getUTCMonth() + 1).padStart(2, '0')}/${f.getUTCFullYear()}`;
    return { hora, dia };
};

/** #menu → menú principal con banner. #menu 3 / #menu juegos (o responder el número) → esa sección. */
export async function ejecutar(ctx: Contexto): Promise<void> {
    const porCategoria = new Map<string, string[]>();
    for (const f of ctx.servicios.listarPlugins()) {
        if (f.permiso === 'owner' && !ctx.esOwner) continue;
        const lista = porCategoria.get(f.categoria) ?? [];
        lista.push(`│ ✿ *${ctx.prefijo}${f.uso}*\n│    ${f.descripcion}`);
        porCategoria.set(f.categoria, lista);
    }
    const visibles = SECCIONES.filter((s) => !s.owner || ctx.esOwner);
    const usadas = new Set(SECCIONES.flatMap((s) => s.cats));
    const otras = [...porCategoria.keys()].filter((c) => !usadas.has(c));
    if (otras.length) visibles.push({ e: '📌', n: 'Otros', d: 'Más comandos.', cats: otras });

    const seccion = (s: (typeof visibles)[number]) => {
        const partes = [`╭─── 🌹 ${s.e} *${s.n.toUpperCase()}* 🌹 ───╮`];
        for (const c of s.cats) {
            const l = porCategoria.get(c);
            if (!l?.length) continue;
            partes.push('│', `│ 🥀 _${c}_`, ...l);
        }
        partes.push('╰──────── ❀ ────────╯', `> 🌹 *Asuna Nexus 2.0*`);
        return partes.join('\n');
    };

    const pedido = quitarTildes(ctx.args.join(' '));
    if (pedido) {
        const n = Number(pedido);
        const s = Number.isInteger(n) ? visibles[n - 1]
            : visibles.find((x) => quitarTildes(x.n).includes(pedido) || x.cats.some((c) => quitarTildes(c).includes(pedido)));
        if (!s) return ctx.responder(`🔎 No existe esa sección. Escribe *${ctx.prefijo}menu* para verlas.`);
        return ctx.responder(seccion(s));
    }

    const { hora, dia } = fecha();
    const total = [...porCategoria.values()].reduce((a, l) => a + l.length, 0);
    const texto = [
        '╭──── [ 🤖 *Asuna Nexus 2.0* 🤖 ] ────╮',
        `│ 👋 *¡Hola, ${ctx.nombre || 'amor'}!*`,
        '│ Bienvenid@ a *Asuna Nexus* ✨',
        '│',
        `│ 👤 Usuario: @${ctx.numero}`,
        '│ 🌎 País: 🇨🇴 Colombia',
        `│ 🕒 Hora: ${hora}`,
        `│ 📅 Fecha: ${dia}`,
        `│ 📜 Comandos: ${total}`,
        '│ 📡 Estado: 🟢 En línea',
        '╰─────────────────────╯',
        '',
        '🌹〰️◇〰️ 📋 *MENÚ PRINCIPAL* 📋 〰️◇〰️🌹',
        '',
        ...visibles.map((s, i) => `${i === 0 ? '┌' : i === visibles.length - 1 ? '└' : '├'} [ ${String(i + 1).padStart(2, '0')} ] ${s.e} *${s.n}* – ${s.d}`),
        '',
        '╔══════════════════════╗',
        '   ✦ Responde con el *número* de la opción.',
        '╚══════════════════════╝',
        '',
        '        🥀 ✦ *Asuna Nexus 2.0* ✦ 🥀',
    ].join('\n');

    if (banner === undefined) banner = await readFile(BANNER).catch(() => null);
    if (banner) await ctx.enviar({ image: banner, caption: texto, mentions: [ctx.remitente] });
    else await ctx.responder(texto, [ctx.remitente]);

    ctx.escuchar(`menu:${ctx.remitente}`, 120_000, async (r) => {
        if (r.remitente !== ctx.remitente) return false;
        const n = Number(r.texto.trim());
        const s = Number.isInteger(n) ? visibles[n - 1] : undefined;
        if (!s) return false;
        await r.responder(seccion(s));
        return true;
    });
}
