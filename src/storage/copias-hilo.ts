// Hilo aparte para las copias (ver hacerCopiaAparte).
import { parentPort, workerData } from 'node:worker_threads';
import { hacerCopia, hayEspacioParaCopia } from './copias.ts';

const { dirDatos, diasRetencion } = workerData as { dirDatos: string; diasRetencion: number };
try {
    if (!hayEspacioParaCopia(dirDatos)) throw new Error('no hay espacio en el disco para otra copia');
    parentPort!.postMessage({ r: await hacerCopia(dirDatos, diasRetencion) });
} catch (e) { parentPort!.postMessage({ error: (e as Error).message }); }
