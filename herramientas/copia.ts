// Copia de seguridad de la base de datos (se puede hacer con el bot encendido: usa la API de backup de SQLite).
// Uso: node herramientas/copia.ts [carpeta-de-datos] [carpeta-destino]
// Guarda nexus-AAAAMMDD-HHMM.db y borra las copias de más de 14 días. Las credenciales de las sesiones
// (carpeta sesiones/) se copian aparte con el script deploy/copia.sh (archivos cerrados = copia consistente).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';

const datos = path.resolve(process.argv[2] ?? 'data');
const destino = path.resolve(process.argv[3] ?? path.join(datos, 'copias'));
fs.mkdirSync(destino, { recursive: true, mode: 0o700 });
const sello = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/(\d{8})(\d{4})/, '$1-$2');
const archivo = path.join(destino, `nexus-${sello}.db`);
const db = new DatabaseSync(path.join(datos, 'nexus.db'), { readOnly: true });
await backup(db, archivo);
db.close();
// Verificación: la copia debe abrir y pasar integrity_check
const prueba = new DatabaseSync(archivo, { readOnly: true });
const r = prueba.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
prueba.close();
if (r.integrity_check !== 'ok') { console.error('❌ La copia salió dañada:', r.integrity_check); process.exit(1); }
let borradas = 0;
for (const f of fs.readdirSync(destino)) {
    const p = path.join(destino, f);
    if (/^nexus-\d{8}-\d{4}\.db$/.test(f) && Date.now() - fs.statSync(p).mtimeMs > 14 * 86_400_000) { fs.rmSync(p); borradas++; }
}
console.log(`✅ Copia verificada: ${archivo} (${borradas} copias viejas borradas)`);
