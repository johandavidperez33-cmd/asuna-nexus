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
    {
        ficha: { id: 'media.sticker', version: '1.0.0', nombres: ['s', 'sticker', 'stiker'], descripcion: 'Convierte una imagen, GIF o video corto en sticker.', uso: 's (con foto o respondiendo a una)', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 90_000, prioridad: 3, enfriamientoMs: 5_000 },
        cargar: () => import('./builtin/media.ts'),
    },
    {
        ficha: { id: 'media.toimg', version: '1.0.0', nombres: ['toimg', 'img'], descripcion: 'Convierte un sticker en imagen.', uso: 'toimg (respondiendo a un sticker)', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 40_000, prioridad: 3, enfriamientoMs: 5_000 },
        cargar: () => import('./builtin/media.ts'),
    },
    {
        ficha: { id: 'media.mp3', version: '1.0.0', nombres: ['mp3', 'toaudio'], descripcion: 'Saca el audio de un video en MP3.', uso: 'mp3 (respondiendo a un video)', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 150_000, prioridad: 3, enfriamientoMs: 10_000 },
        cargar: () => import('./builtin/media.ts'),
    },
    {
        ficha: { id: 'media.play', version: '1.0.0', nombres: ['play', 'musica', 'música'], descripcion: 'Busca una canción en YouTube y la manda en audio.', uso: 'play [canción o link]', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 200_000, prioridad: 3, enfriamientoMs: 20_000 },
        cargar: () => import('./builtin/descargas.ts'),
    },
    {
        ficha: { id: 'media.video', version: '1.0.0', nombres: ['video', 'ytmp4'], descripcion: 'Busca un video en YouTube y lo manda (máx. 480p).', uso: 'video [nombre o link]', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 200_000, prioridad: 3, enfriamientoMs: 30_000 },
        cargar: () => import('./builtin/descargas.ts'),
    },
];
