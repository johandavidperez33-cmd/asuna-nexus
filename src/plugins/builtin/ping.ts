import type { Contexto } from '../runtime.ts';

export async function ejecutar(ctx: Contexto): Promise<void> {
    const t0 = performance.now();
    await ctx.reaccionar('🏓');
    const ms = Math.round(performance.now() - t0);
    await ctx.responder(`🏓 *Pong!* Respondí en *${ms} ms*.`);
}
