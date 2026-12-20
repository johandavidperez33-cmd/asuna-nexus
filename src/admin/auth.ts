// Autenticación de la API de administración:
// - La clave del administrador nunca se guarda: solo su SHA-256 (en .env), comparado en tiempo constante.
// - Al entrar se entrega un token firmado (HMAC-SHA256) que dura pocos minutos.
// - "Cerrar todas las sesiones" invalida cualquier token emitido antes de ese momento.

import crypto from 'node:crypto';

export interface DatosToken {
    sub: string;
    rol: 'owner' | 'admin' | 'lector';
    iat: number;
    exp: number;
    jti: string;
}

export function sha256(texto: string): string {
    return crypto.createHash('sha256').update(texto, 'utf8').digest('hex');
}

export function claveCorrecta(clave: string, hashEsperado: string): boolean {
    const a = Buffer.from(sha256(clave), 'hex');
    const b = Buffer.from(hashEsperado, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export function firmarToken(datos: Omit<DatosToken, 'iat' | 'exp' | 'jti'>, secreto: string, minutos: number): { token: string; exp: number } {
    const iat = Math.floor(Date.now() / 1000);
    const cuerpo: DatosToken = { ...datos, iat, exp: iat + minutos * 60, jti: crypto.randomBytes(9).toString('base64url') };
    const carga = b64(JSON.stringify(cuerpo));
    const firma = b64(crypto.createHmac('sha256', secreto).update(carga).digest());
    return { token: `${carga}.${firma}`, exp: cuerpo.exp };
}

export function verificarToken(token: string, secreto: string, revocadosAntes: number): DatosToken | null {
    const [carga, firma, extra] = token.split('.');
    if (!carga || !firma || extra !== undefined) return null;
    const esperada = crypto.createHmac('sha256', secreto).update(carga).digest();
    const recibida = Buffer.from(firma, 'base64url');
    if (recibida.length !== esperada.length || !crypto.timingSafeEqual(recibida, esperada)) return null;
    let d: DatosToken;
    try { d = JSON.parse(Buffer.from(carga, 'base64url').toString('utf8')) as DatosToken; } catch { return null; }
    const ahora = Math.floor(Date.now() / 1000);
    if (typeof d.exp !== 'number' || d.exp <= ahora) return null;
    if (typeof d.iat !== 'number' || d.iat < revocadosAntes) return null;
    return d;
}
