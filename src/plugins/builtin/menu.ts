import { readFile } from 'node:fs/promises';
import type { Contexto } from '../runtime.ts';
import { TITULO_MENU } from '../menu-numeros.ts';
import { ajuste } from '../../core/ajustes.ts';

const quitarTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const BANNER = new URL('../../../assets/banner.jpg', import.meta.url);
let banner: Buffer | null | undefined;

// Foto (banner morado neón) de cada salón. Se lee una vez y se guarda en memoria.
const SALONES = new URL('../../../assets/salones/', import.meta.url);
const bannerSalon = new Map<string, Buffer | null>();
const cargarSalon = async (img: string): Promise<Buffer | null> => {
    if (!bannerSalon.has(img)) bannerSalon.set(img, await readFile(new URL(`${img}.jpg`, SALONES)).catch(() => null));
    return bannerSalon.get(img) ?? null;
};

/** Secciones del menú principal: número → emoji, nombre, descripción, categorías y foto del salón. `corta`: para que quepa en una línea del menú. */
const SECCIONES: { e: string; n: string; d: string; corta?: string; cats: string[]; img?: string; owner?: boolean }[] = [
    { e: '🛡️', n: 'Admins', d: 'Pongo orden en tu grupo', img: 'admins', cats: ['Admins del grupo'] },
    { e: '🤖', n: 'Sub-Bots', d: 'Cuido tus bots', img: 'subbots', cats: ['Sub-bots'] },
    { e: '💰', n: 'Economía', d: 'Muevo tu dinero', img: 'economia', cats: ['Perfil y economía', 'Minijuegos de dinero'] },
    { e: '🎮', n: 'Juegos', d: 'Jugamos un rato', img: 'juegos', cats: ['Juegos de grupo', 'Piedra, papel o tijera', 'Diversión'] },
    { e: '🃏', n: 'Colecciones', d: 'Atrapa personajes', img: 'colecciones', cats: ['Waifus y nekos', 'Colección Pokémon', 'Dragon Ball Z'] },
    { e: '💞', n: 'Social', d: 'Abraza o molesta a alguien', corta: 'Abraza o molesta', img: 'social', cats: ['Social y comunidad', 'Interacciones con GIF'] },
    { e: '📥', n: 'Descargas', d: 'Te pongo música', img: 'descargas', cats: ['Descargas'] },
    { e: '🎨', n: 'Stickers', d: 'Hago tus stickers', img: 'stickers', cats: ['Stickers e imágenes'] },
    { e: '🧠', n: 'IA', d: 'Pregúntame lo que sea', img: 'ia', cats: ['Inteligencia artificial'] },
    { e: '🌐', n: 'Internet', d: 'Clima, fútbol y más', img: 'internet', cats: ['Internet y deportes'] },
    { e: '🧰', n: 'Herramientas', d: 'Te ayudo con pendientes', corta: 'Te ayudo', img: 'herramientas', cats: ['Herramientas'] },
    { e: '🔞', n: '+18', d: 'Solo adultos, con #18on', corta: 'Solo adultos', img: 'mas18', cats: ['Interacciones +18'] },
    // Al final: así cada número abre lo mismo para todos, sea quien sea el que responda.
    { e: '👑', n: 'Owner', d: 'Los secretos del trono', img: 'owner', cats: ['Owner'], owner: true },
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
        lista.push(`💜 *${ctx.prefijo}${f.uso}*\n      _${f.descripcion}_`);
        porCategoria.set(f.categoria, lista);
    }
    const visibles = SECCIONES.filter((s) => !s.owner || ctx.esOwner);
    const usadas = new Set(SECCIONES.flatMap((s) => s.cats));
    const otras = [...porCategoria.keys()].filter((c) => !usadas.has(c));
    if (otras.length) visibles.push({ e: '📌', n: 'Otros', d: 'Más sorpresas', cats: otras });

    const total = (x: (typeof visibles)[number]) => x.cats.reduce((n, c) => n + (porCategoria.get(c)?.length ?? 0), 0);
    const quien = ctx.nombre || 'mi amor';
    const TECHO = '╭─────── 🌹 ───────╮', PISO = '╰─────── 🌹 ───────╯';
    // Salón: título, subcategorías y comandos. Solo formato que WhatsApp entiende (*negrita*, _cursiva_, `código`, > cita).
    const seccion = (s: (typeof visibles)[number]) => {
        const partes = ['🚪 _Las puertas se abren…_', '', TECHO, `  ${s.e} *SALÓN DE ${s.n.toUpperCase()}*`, PISO, `> 💜 ${s.d} · *${total(s)}* comandos`];
        for (const c of s.cats) {
            const l = porCategoria.get(c);
            if (!l?.length) continue;
            partes.push('', `🌹 *${c}*`, ...l);
        }
        partes.push('', '👑 _¿Con cuál empezamos?_', `> 🌹 _${pie}_ · ↩️ *${ctx.prefijo}menu* para volver`);
        return partes.join('\n');
    };
    // Envía el salón: foto morado neón + texto si está el banner y el ajuste; si no, solo texto.
    const enviarSeccion = async (d: { responder: Contexto['responder']; enviar: Contexto['enviar'] }, s: (typeof visibles)[number]) => {
        const texto = seccion(s);
        const foto = s.img && ajuste<boolean>('menu.bannerSalones') ? await cargarSalon(s.img) : null;
        if (foto) await d.enviar({ image: foto, caption: texto });
        else await d.responder(texto);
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
        return enviarSeccion(ctx, s);
    }

    const { hora, dia } = fecha();
    // El marco crece con el nombre y termina justo donde acaba el título (medido en WhatsApp: 23 letras en negrita + corona ≈ 19 rayas).
    const titulo = `El Reino de ${nombre}`;
    const raya = '─'.repeat(Math.min(28, Math.max(16, Math.round(titulo.length * 0.826))));
    const texto = [
        `╭${raya}╮`,
        `  👑 *${titulo}*`,
        `╰${raya}╯`,
        '',
        `Hola, *${quien}* 💜 Soy ${nombre.split(' ')[0]}, tu reina 👑`,
        '¿Qué hacemos hoy?',
        `> 🕒 ${hora} · 📅 ${dia}`,
        `> 🌎 ${ajuste('menu.pais')} · 🟢 En línea`,
        '',
        TITULO_MENU,
        '',
        ...visibles.map((s, i) => `*${i + 1}* ➜ ${s.e} *${s.n}* · _${s.corta ?? s.d}_`),
        '',
        `💜 Responde con el *número* (ej: *4*) o escribe *${ctx.prefijo}menu juegos*`,
        `> 👑 _${pie}_`,
    ].join('\n');

    if (ajuste<boolean>('menu.banner') && banner === undefined) banner = await readFile(BANNER).catch(() => null);
    if (banner && ajuste<boolean>('menu.banner')) await ctx.enviar({ image: banner, caption: texto, mentions: [ctx.remitente] });
    else await ctx.responder(texto, [ctx.remitente]);

    ctx.escuchar('menu', 300_000, async (r) => {
        // Los números los atiende el motor (con los permisos de quien responde). Aquí, solo el nombre exacto de la sección.
        const q = quitarTildes(r.texto.trim());
        const s = visibles.find((x) => !x.owner && quitarTildes(x.n) === q);
        if (!s) return false;
        await enviarSeccion(r, s);
        return true;
    });
}
