// Copia de seguridad (se puede hacer con el bot encendido). Uso: node herramientas/copia.ts [carpeta-de-datos]
// Copia nexus.db y SOLO las sesiones que cambiaron desde la última copia. Verifica cada archivo. Guarda 14 días.
import path from 'node:path';
import { hacerCopia } from '../src/storage/copias.ts';

const r = await hacerCopia(path.resolve(process.argv[2] ?? 'data'));
console.log(`✅ Copia verificada en ${r.carpeta} (${r.sesiones} sesiones copiadas, ${r.omitidas} sin cambios)`);
