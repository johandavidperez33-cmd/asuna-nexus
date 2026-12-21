// Socket falso para probar sin WhatsApp: se controla a mano qué "pasa" en la conexión.
import { EventEmitter } from 'node:events';
import type { SocketMinimo } from '../src/sessions/connection.ts';
import type { Config } from '../src/config.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export class SocketFalso implements SocketMinimo {
    ev = new EventEmitter();
    enviados: { jid: string; contenido: Record<string, unknown> }[] = [];
    terminado = false;
    authState = { creds: { registered: false } };
    user: { id: string } | undefined;
    end(): void { this.terminado = true; }
    abrir(): void { this.ev.emit('connection.update', { connection: 'open' }); }
    pedirQr(): void { this.ev.emit('connection.update', { qr: 'qr-falso' }); }
    cerrar(codigo?: number): void {
        this.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { message: 'cerrada', output: { statusCode: codigo } } } });
    }
    async requestPairingCode(): Promise<string> { return 'ABCD1234'; }
    async sendMessage(jid: string, contenido: Record<string, unknown>): Promise<unknown> {
        this.enviados.push({ jid, contenido });
        return {};
    }
    /** Acciones de admin que el bot hizo en grupos (sacar, cerrar…). */
    grupo: string[] = [];
    async groupParticipantsUpdate(jid: string, jids: string[], accion: string): Promise<unknown> { this.grupo.push(`${accion}:${jids.join(',')}`); return []; }
    async groupSettingUpdate(jid: string, ajuste: string): Promise<void> { this.grupo.push(ajuste); }
    async groupInviteCode(): Promise<string> { return 'CodigoDePrueba123'; }
    async groupMetadata(): Promise<{ participants: { id: string; admin?: string | null; phoneNumber?: string }[] }> {
        return { participants: [{ id: 'admin@s.whatsapp.net', admin: 'admin' }, { id: 'normal@s.whatsapp.net' },
            { id: '111222333@lid', phoneNumber: '573000000001@s.whatsapp.net' }, { id: '444555666@lid', phoneNumber: '573000000070@s.whatsapp.net', admin: 'admin' }] };
    }
}

export function dirTemporal(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-prueba-'));
}

export function configPrueba(dir: string, extra: Partial<Config> = {}): Config {
    return {
        nodoId: 'nodo-prueba', dirDatos: dir, owners: ['573000000001'], prefijos: ['#'], numeroPrincipal: '',
        admin: { puerto: 0, host: '127.0.0.1', claveHash: '', secretoTokens: 'x'.repeat(40), tokenMinutos: 15 },
        recursos: { presupuestoMB: 4096, reservaSistemaMB: 0, concurrencia: 8, arranquesPorSegundo: 1000 },
        nivelLog: 'silent', claveBoveda: null, ...extra,
    };
}

export const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
