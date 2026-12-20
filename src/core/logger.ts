// Registro (logs) con pino. Tapa claves, tokens y credenciales para que nunca queden escritos.

import pino from 'pino';

export const CAMPOS_SECRETOS = [
    'clave', 'password', 'token', 'secreto', 'authorization', 'creds', 'keys',
    '*.clave', '*.password', '*.token', '*.secreto', '*.authorization', '*.creds', '*.keys',
    'req.headers.authorization', 'headers.authorization',
];

export function crearLogger(nivel: string): pino.Logger {
    return pino({
        level: nivel,
        base: undefined,
        redact: { paths: CAMPOS_SECRETOS, censor: '[oculto]' },
        timestamp: pino.stdTimeFunctions.isoTime,
    });
}

export type Logger = pino.Logger;
