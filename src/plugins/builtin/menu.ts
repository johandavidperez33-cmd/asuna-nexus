import type { Contexto } from '../runtime.ts';

export async function ejecutar(ctx: Contexto): Promise<void> {
    const porCategoria = new Map<string, string[]>();
    for (const f of ctx.servicios.listarPlugins()) {
        if (f.permiso === 'owner' && !ctx.esOwner) continue;
        const lista = porCategoria.get(f.categoria) ?? [];
        lista.push(`• *${ctx.prefijo}${f.uso}* — ${f.descripcion}`);
        porCategoria.set(f.categoria, lista);
    }
    const partes = ['🌹 *ASUNA NEXUS* 🌹', ''];
    for (const [cat, lineas] of porCategoria) partes.push(`*${cat}*`, ...lineas, '');
    await ctx.responder(partes.join('\n').trim());
}
