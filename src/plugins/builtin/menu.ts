import type { Contexto } from '../runtime.ts';

const quitarTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** #menu → categorías. #menu [categoría] → sus comandos (con buscar por parte del nombre). */
export async function ejecutar(ctx: Contexto): Promise<void> {
    const porCategoria = new Map<string, string[]>();
    for (const f of ctx.servicios.listarPlugins()) {
        if (f.permiso === 'owner' && !ctx.esOwner) continue;
        const lista = porCategoria.get(f.categoria) ?? [];
        lista.push(`• *${ctx.prefijo}${f.uso}* — ${f.descripcion}`);
        porCategoria.set(f.categoria, lista);
    }
    const pedido = quitarTildes(ctx.args.join(' '));
    if (pedido) {
        const cat = [...porCategoria.keys()].find((c) => quitarTildes(c).includes(pedido));
        if (!cat) return ctx.responder(`🔎 No hay una categoría "${ctx.args.join(' ')}". Escribe *${ctx.prefijo}menu* para verlas.`);
        return ctx.responder(`🌹 *${cat}*\n\n${porCategoria.get(cat)!.join('\n')}`);
    }
    const total = [...porCategoria.values()].reduce((a, l) => a + l.length, 0);
    const partes = ['🌹 *ASUNA NEXUS* 🌹', `_${total} comandos_`, ''];
    for (const [cat, lineas] of porCategoria) partes.push(`▸ *${cat}* (${lineas.length})`);
    partes.push('', `Mira una con *${ctx.prefijo}menu [categoría]*. Ej: *${ctx.prefijo}menu economia*`);
    await ctx.responder(partes.join('\n'));
}
