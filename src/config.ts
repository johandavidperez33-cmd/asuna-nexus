// Configuración: se lee de variables de entorno (archivo .env en el servidor, nunca en el código).
// Si falta algo obligatorio o un valor es inválido, el bot NO arranca y dice qué falta.

import path from 'node:path';
import { leerLlaveMaestra } from './sessions/boveda.ts';

export interface Config {
    /** Identificador de este servidor (para repartir sesiones entre varios VPS). */
    nodoId: string;
    dirDatos: string;
    /** Números del Owner, solo dígitos con código de país. */
    owners: string[];
    prefijos: string[];
    /** Número del bot principal (para vincularlo por código). Vacío = se vincula después desde la API. */
    numeroPrincipal: string;
    admin: {
        puerto: number;
        host: string;
        /** SHA-256 en hex de la clave de administrador (nunca la clave en texto). */
        claveHash: string;
        /** Secreto para firmar los tokens de corta duración (mínimo 32 caracteres). */
        secretoTokens: string;
        tokenMinutos: number;
    };
    recursos: {
        presupuestoMB: number;
        reservaSistemaMB: number;
        concurrencia: number;
        /** Sesiones que pueden arrancar por segundo (evita tormentas de reconexión). */
        arranquesPorSegundo: number;
        /** Reconexiones por segundo tras un corte general (por defecto 20). */
        reconexionesPorSegundo?: number;
        /** Máximo de sesiones en este proceso (0 = sin tope). */
        maxSesiones?: number;
    };
    /** 'completo' = bot principal + APIs + sub-bots. 'trabajador' = solo sub-bots. */
    rol?: 'completo' | 'trabajador';
    nivelLog: string;
    /** Llave maestra (32 bytes) para cifrar las credenciales de WhatsApp. null = sin cifrar (solo para pruebas). */
    claveBoveda: Buffer | null;
}

export class ErrorConfig extends Error {
    constructor(mensaje: string) {
        super(mensaje);
        this.name = 'ErrorConfig';
    }
}

function entero(env: NodeJS.ProcessEnv, clave: string, porDefecto: number, min: number, max: number): number {
    const crudo = env[clave];
    if (crudo === undefined || crudo === '') return porDefecto;
    const n = Number(crudo);
    if (!Number.isInteger(n) || n < min || n > max) throw new ErrorConfig(`${clave} debe ser un entero entre ${min} y ${max} (llegó "${crudo}")`);
    return n;
}

function lista(crudo: string | undefined): string[] {
    return (crudo ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

export function leerConfig(env: NodeJS.ProcessEnv = process.env): Config {
    const errores: string[] = [];
    const owners = lista(env.NEXUS_OWNERS).map((n) => n.replace(/\D/g, ''));
    if (!owners.length) errores.push('NEXUS_OWNERS: pon al menos un número de Owner (ej: 573001234567)');
    if (owners.some((n) => n.length < 8 || n.length > 15)) errores.push('NEXUS_OWNERS: cada número debe tener de 8 a 15 dígitos');

    const claveHash = (env.NEXUS_ADMIN_CLAVE_SHA256 ?? '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(claveHash)) errores.push('NEXUS_ADMIN_CLAVE_SHA256: falta o no es un SHA-256 en hex (usa: node herramientas/clave.ts)');
    const secretoTokens = env.NEXUS_SECRETO_TOKENS ?? '';
    if (secretoTokens.length < 32) errores.push('NEXUS_SECRETO_TOKENS: falta o tiene menos de 32 caracteres');

    const numeroPrincipal = (env.NEXUS_NUMERO_PRINCIPAL ?? '').replace(/\D/g, '');
    if (numeroPrincipal && (numeroPrincipal.length < 8 || numeroPrincipal.length > 15)) errores.push('NEXUS_NUMERO_PRINCIPAL: debe tener de 8 a 15 dígitos');

    let config: Config | undefined;
    try {
        config = {
            nodoId: (env.NEXUS_NODO_ID ?? 'nodo-1').replace(/[^\w.-]/g, '').slice(0, 40) || 'nodo-1',
            dirDatos: path.resolve(env.NEXUS_DATOS ?? 'data'),
            owners,
            prefijos: lista(env.NEXUS_PREFIJOS ?? '#,.,!').slice(0, 5),
            numeroPrincipal,
            admin: {
                puerto: entero(env, 'NEXUS_ADMIN_PUERTO', 8787, 1, 65535),
                host: env.NEXUS_ADMIN_HOST ?? '127.0.0.1',
                claveHash,
                secretoTokens,
                tokenMinutos: entero(env, 'NEXUS_TOKEN_MINUTOS', 15, 1, 1440),
            },
            recursos: {
                presupuestoMB: entero(env, 'NEXUS_PRESUPUESTO_MB', 1536, 128, 1_048_576),
                reservaSistemaMB: entero(env, 'NEXUS_RESERVA_SISTEMA_MB', 256, 0, 1_048_576),
                concurrencia: entero(env, 'NEXUS_CONCURRENCIA', 16, 1, 1024),
                arranquesPorSegundo: entero(env, 'NEXUS_ARRANQUES_POR_SEGUNDO', 3, 1, 1000),
                reconexionesPorSegundo: entero(env, 'NEXUS_RECONEXIONES_POR_SEGUNDO', 20, 1, 1000),
                maxSesiones: entero(env, 'NEXUS_MAX_SESIONES', 0, 0, 1_000_000),
            },
            rol: env.NEXUS_ROL === 'trabajador' ? 'trabajador' : 'completo',
            nivelLog: env.NEXUS_LOG ?? 'info',
            claveBoveda: leerLlaveMaestra(env.NEXUS_CLAVE_BOVEDA),
        };
    } catch (e) {
        errores.push((e as Error).message);
    }
    if (env.NEXUS_ROL && !['completo', 'trabajador'].includes(env.NEXUS_ROL)) errores.push('NEXUS_ROL: debe ser completo o trabajador');
    if (errores.length || !config) throw new ErrorConfig('Configuración inválida:\n- ' + errores.join('\n- '));
    return config;
}
