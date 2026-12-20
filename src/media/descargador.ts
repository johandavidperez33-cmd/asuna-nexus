// Descarga de medios de WhatsApp como stream, cortando si pasa del límite (no se llena la RAM).
import { downloadContentFromMessage } from 'baileys';
import type { Descargador } from '../messages/engine.ts';

export const descargadorBaileys: Descargador = async (contenido, tipo, maxBytes) => {
    const flujo = await downloadContentFromMessage(contenido as never, tipo);
    const partes: Buffer[] = [];
    let total = 0;
    for await (const c of flujo as AsyncIterable<Buffer>) {
        total += c.length;
        if (total > maxBytes) { flujo.destroy(); throw new Error('El archivo es demasiado grande'); }
        partes.push(c);
    }
    return Buffer.concat(partes);
};
