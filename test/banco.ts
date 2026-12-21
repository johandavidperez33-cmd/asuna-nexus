import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import type { MensajeEntrante } from '../src/messages/engine.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

const log = crearLogger('silent');
const GRUPO = '120363000000000123@g.us';
const ANA = '573000000021@s.whatsapp.net', BETO = '573000000022@s.whatsapp.net';
let n = 0;

/** Banco de pruebas: manda textos como si fueran de WhatsApp y devuelve lo que el bot respondió. */
export function banco() {
    const dir = dirTemporal();
    const nx = new Nexus(configPrueba(dir), async () => new SocketFalso(), REGISTROS, log);
    const s = new SocketFalso();
    // En pruebas, sin GIF por defecto (no hay internet); la prueba de animaciones los prende.
    nx.ajustes.cambiar({ 'gif.activos': false });
    const decir = async (texto: string, de = ANA, o: { menciones?: string[]; chat?: string; alt?: string } = {}) => {
        const antes = s.enviados.length;
        const chat = o.chat ?? GRUPO;
        const m: MensajeEntrante = {
            key: { id: 'J' + ++n, remoteJid: chat, participant: chat.endsWith('@g.us') ? de : undefined, fromMe: false,
                ...(o.alt ? (chat.endsWith('@g.us') ? { participantAlt: o.alt } : { remoteJidAlt: o.alt }) : {}) }, pushName: 'P',
            message: o.menciones ? { extendedTextMessage: { text: texto, contextInfo: { mentionedJid: o.menciones } } } : { conversation: texto },
            messageTimestamp: Math.floor(Date.now() / 1000),
        };
        nx.mensajes.recibir('principal', s, m);
        await esperar(25);
        return s.enviados.slice(antes).map((e) => String(e.contenido.text ?? e.contenido.caption ?? '')).join('\n');
    };
    return { nx, s, decir, dir };
}

