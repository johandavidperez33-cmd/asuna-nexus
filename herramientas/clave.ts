// Genera la configuración secreta del panel: el SHA-256 de tu clave y un secreto para los tokens.
// Uso: node herramientas/clave.ts "mi clave larga"
import crypto from 'node:crypto';
const clave = process.argv[2] ?? '';
if (clave.length < 12) { console.error('❌ Escribe una clave de al menos 12 caracteres: node herramientas/clave.ts "mi clave larga"'); process.exit(1); }
console.log(`NEXUS_ADMIN_CLAVE_SHA256=${crypto.createHash('sha256').update(clave, 'utf8').digest('hex')}`);
console.log(`NEXUS_SECRETO_TOKENS=${crypto.randomBytes(32).toString('base64url')}`);
