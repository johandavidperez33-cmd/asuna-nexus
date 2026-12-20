import type { Contexto } from '../runtime.ts';

const DIARIO = 30_000;
const ESPERA_MS = 24 * 3_600_000;
const dinero = (n: number) => `¥${n.toLocaleString('es-CO')}`;

export async function ejecutar(ctx: Contexto): Promise<void> {
    if (ctx.comando === 'daily' || ctx.comando === 'diario') return daily(ctx);
    if (ctx.esOwner) return ctx.responder('💰 Tu saldo: *∞* (Owner).');
    const u = ctx.db.usuario(ctx.remitente);
    await ctx.responder(`💰 Tu saldo: *${dinero(u?.monedas ?? 0)}*`);
}

async function daily(ctx: Contexto): Promise<void> {
    const clave = `daily:${ctx.remitente}`;
    const ultimo = ctx.db.ajuste<number>(clave, 0);
    const falta = ultimo + ESPERA_MS - Date.now();
    if (falta > 0 && !ctx.esOwner) {
        const h = Math.floor(falta / 3_600_000), m = Math.ceil((falta % 3_600_000) / 60_000);
        await ctx.responder(`⏰ Ya reclamaste tu diario. Vuelve en *${h} h ${m} min*.`);
        return;
    }
    const saldo = ctx.db.transaccion(() => {
        ctx.db.guardarAjuste(clave, Date.now());
        return ctx.db.sumarMonedas(ctx.remitente, DIARIO);
    });
    await ctx.responder(`🎁 Reclamaste *${dinero(DIARIO)}*.` + (ctx.esOwner ? '' : ` Saldo: *${dinero(saldo ?? 0)}*`));
}
