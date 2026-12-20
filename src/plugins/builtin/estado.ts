import type { Contexto } from '../runtime.ts';

export async function ejecutar(ctx: Contexto): Promise<void> {
    const e = ctx.servicios.estadoSistema() as {
        memoria: { rssMB: number; heapUsadoMB: number; nivel: string; sistemaLibreMB: number };
        sesiones: Record<string, number>; pendientes: number; cola: { enCurso: number; esperando: number[] }; uptimeS: number;
    };
    const ses = Object.entries(e.sesiones).map(([k, v]) => `${k}: ${v}`).join(' · ') || 'ninguna';
    await ctx.responder(
        `📊 *Estado de Asuna Nexus*\n\n` +
        `🧠 RAM del bot: *${e.memoria.rssMB.toFixed(0)} MB* (heap ${e.memoria.heapUsadoMB.toFixed(0)} MB)\n` +
        `💾 RAM libre del servidor: *${e.memoria.sistemaLibreMB.toFixed(0)} MB*\n` +
        `🚦 Presión: *${e.memoria.nivel}*\n` +
        `🤖 Sesiones: ${ses}\n` +
        `⏳ Por arrancar: ${e.pendientes}\n` +
        `📥 Comandos en curso: ${e.cola.enCurso} · esperando: ${e.cola.esperando.reduce((a, b) => a + b, 0)}\n` +
        `⏱️ Encendido hace: ${Math.floor(e.uptimeS / 3600)} h ${Math.floor((e.uptimeS % 3600) / 60)} min`);
}
