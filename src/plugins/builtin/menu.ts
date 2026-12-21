import { readFile } from 'node:fs/promises';
import type { Contexto } from '../runtime.ts';
import { TITULO_MENU } from '../menu-numeros.ts';
import { ajuste } from '../../core/ajustes.ts';

const quitarTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const BANNER = new URL('../../../assets/banner.jpg', import.meta.url);
let banner: Buffer | null | undefined;

/** Secciones del menú principal: número → emoji, nombre, descripción y categorías que agrupa. */
const SECCIONES: { e: string; n: string; d: string; cats: string[]; owner?: boolean }[] = [
    { e: '🛡️', n: 'Admins', d: 'Manda el grupo', cats: ['Admins del grupo'] },
    { e: '🤖', n: 'Sub-Bots', d: 'Tus bots', cats: ['Sub-bots'] },
    { e: '💰', n: 'Economía', d: 'Banco y casino', cats: ['Perfil y economía', 'Minijuegos de dinero'] },
    { e: '🎮', n: 'Juegos', d: 'Diversión', cats: ['Juegos de grupo', 'Piedra, papel o tijera', 'Diversión'] },
    { e: '🃏', n: 'Colecciones', d: 'Waifus y más', cats: ['Waifus y nekos', 'Colección Pokémon', 'Dragon Ball Z'] },
    { e: '💞', n: 'Social', d: 'Interactúa', cats: ['Social y comunidad', 'Interacciones con GIF'] },
    { e: '📥', n: 'Descargas', d: 'Música y videos', cats: ['Descargas'] },
    { e: '🎨', n: 'Stickers', d: 'Crea y edita', cats: ['Stickers e imágenes'] },
    { e: '🧠', n: 'IA', d: 'Pregúntale a Asuna', cats: ['Inteligencia artificial'] },
    { e: '🌐', n: 'Internet', d: 'Clima y fútbol', cats: ['Internet y deportes'] },
    { e: '🧰', n: 'Herramientas', d: 'Utilidades', cats: ['Herramientas'] },
    { e: '🔞', n: '+18', d: 'Con #18on', cats: ['Interacciones +18'] },
    // Al final: así cada número abre lo mismo para todos, sea quien sea el que responda.
    { e: '👑', n: 'Owner', d: 'Control', cats: ['Owner'], owner: true },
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
    const nombre = String(ajuste('general.nombre'));
    const pie = String(ajuste('menu.pie'));
    const porCategoria = new Map<string, string[]>();
    for (const f of ctx.servicios.listarPlugins()) {
        if (f.permiso === 'owner' && !ctx.esOwner) continue;
        const lista = porCategoria.get(f.categoria) ?? [];
        lista.push(`  ◦ *${ctx.prefijo}${f.uso}*\n     _${f.descripcion}_`);
        porCategoria.set(f.categoria, lista);
    }
    const visibles = SECCIONES.filter((s) => !s.owner || ctx.esOwner);
    const usadas = new Set(SECCIONES.flatMap((s) => s.cats));
    const otras = [...porCategoria.keys()].filter((c) => !usadas.has(c));
    if (otras.length) visibles.push({ e: '📌', n: 'Otros', d: 'Extras', cats: otras });

    const total = (x: (typeof visibles)[number]) => x.cats.reduce((n, c) => n + (porCategoria.get(c)?.length ?? 0), 0);
    const RAYA = '━━━━━━━━━━━━━━━━━━━━';
    // Sección: título, subcategorías y comandos. Solo formato que WhatsApp entiende (*negrita*, _cursiva_, `código`, > cita).
    const seccion = (s: (typeof visibles)[number]) => {
        const partes = [`✦ ━━ 『 ${s.e} *${s.n.toUpperCase()}* 』 ━━ ✦`, `> ${s.d} · ${total(s)} comandos`];
        for (const c of s.cats) {
            const l = porCategoria.get(c);
            if (!l?.length) continue;
            partes.push('', `▸ *${c}*`, ...l);
        }
        partes.push('', RAYA, `> 🌹 _${pie}_ · ↩️ *${ctx.prefijo}menu* para volver`);
        return partes.join('\n');
    };

    const buscar = (t: string) => {
        const q = quitarTildes(t.trim()).replace(/^[#.!/]/, '');
        if (!q) return undefined;
        if (/^\d+$/.test(q)) return visibles[Number(q) - 1];
        return visibles.find((x) => quitarTildes(x.n) === q) ?? visibles.find((x) => quitarTildes(x.n).includes(q)) ?? visibles.find((x) => x.cats.some((c) => quitarTildes(c).includes(q)));
    };
    const pedido = /^\d+$/.test(ctx.comando) ? ctx.comando : quitarTildes(ctx.args.join(' '));
    if (pedido) {
        const s = buscar(pedido);
        if (!s) return ctx.responder(`🔎 No existe esa sección. Escribe *${ctx.prefijo}menu* para verlas.`);
        return ctx.responder(seccion(s));
    }

    const { hora, dia } = fecha();
    const texto = [
        `✦ ━━━ 『 🌹 *${nombre}* 』 ━━━ ✦`,
        `> 👋 Hola, *${ctx.nombre || 'amor'}* · @${ctx.numero}`,
        `> 🕒 ${hora} · 📅 ${dia} · 🟢 En línea`,
        `> 🌎 ${ajuste('menu.pais')}`,
        '',
        TITULO_MENU,
        '',
        ...visibles.map((s, i) => `\`${String(i + 1).padStart(2, '0')}\` ${s.e} *${s.n}* · _${s.d}_`),
        '',
        RAYA,
        `💬 Responde con el *número* (ej: *4*) o escribe *${ctx.prefijo}menu juegos*`,
        `> 🌹 _${pie}_`,
    ].join('\n');

    if (ajuste<boolean>('menu.banner') && banner === undefined) banner = await readFile(BANNER).catch(() => null);
    if (banner && ajuste<boolean>('menu.banner')) await ctx.enviar({ image: banner, caption: texto, mentions: [ctx.remitente] });
    else await ctx.responder(texto, [ctx.remitente]);

    ctx.escuchar('menu', 300_000, async (r) => {
        // Los números los atiende el motor (con los permisos de quien responde). Aquí, solo el nombre exacto de la sección.
        const q = quitarTildes(r.texto.trim());
        const s = visibles.find((x) => !x.owner && quitarTildes(x.n) === q);
        if (!s) return false;
        await r.responder(seccion(s));
        return true;
    });
}
