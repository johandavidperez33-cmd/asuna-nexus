// Lista de plugins. Aquí solo va la FICHA de cada uno; su código se carga la primera vez que se usa.
// Para agregar un comando: crea builtin/<nombre>.ts con `export async function ejecutar(ctx)` y agrega su ficha aquí.

import type { Registro } from './runtime.ts';

export const REGISTROS: Registro[] = [
    {
        ficha: { id: 'ping', version: '1.0.0', nombres: ['ping'], descripcion: 'Mide cuánto tarda el bot en responder.', uso: 'ping', categoria: 'Utilidades', permiso: 'todos', timeoutMs: 5_000, prioridad: 2, enfriamientoMs: 3_000 },
        cargar: () => import('./builtin/ping.ts'),
    },
    {
        ficha: { id: 'menu', version: '1.0.0', nombres: ['menu', 'menú', 'help', 'ayuda'], descripcion: 'Muestra los comandos.', uso: 'menu', categoria: 'Utilidades', permiso: 'todos', timeoutMs: 5_000, prioridad: 2, enfriamientoMs: 5_000 },
        cargar: () => import('./builtin/menu.ts'),
    },
    {
        ficha: { id: 'economia.balance', version: '1.0.0', nombres: ['balance', 'bal', 'saldo'], descripcion: 'Tu saldo de monedas.', uso: 'balance', categoria: 'Economía', permiso: 'todos', timeoutMs: 5_000, prioridad: 2 },
        cargar: () => import('./builtin/economia.ts'),
    },
    {
        ficha: { id: 'economia.daily', version: '1.0.0', nombres: ['daily', 'diario'], descripcion: 'Reclama ¥30.000 cada 24 horas.', uso: 'daily', categoria: 'Economía', permiso: 'todos', timeoutMs: 5_000, prioridad: 2 },
        cargar: () => import('./builtin/economia.ts'),
    },
    {
        ficha: { id: 'subbot.code', version: '1.0.0', nombres: ['code', 'subbot', 'serbot'], descripcion: 'Vincula tu número como sub-bot (te da un código).', uso: 'code', categoria: 'Sub-bots', permiso: 'todos', timeoutMs: 30_000, prioridad: 2, enfriamientoMs: 120_000 },
        cargar: () => import('./builtin/subbot.ts'),
    },
    {
        ficha: { id: 'sistema.estado', version: '1.0.0', nombres: ['estado', 'status'], descripcion: 'Estado del servidor: memoria, sesiones y colas.', uso: 'estado', categoria: 'Owner', permiso: 'owner', timeoutMs: 5_000, prioridad: 2 },
        cargar: () => import('./builtin/estado.ts'),
    },
];
