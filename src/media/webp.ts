// Agrega a un WebP los metadatos de sticker de WhatsApp (nombre del pack y autor) en un bloque EXIF.
// Manipula el contenedor RIFF directamente: no necesita webpmux ni otra dependencia.

const JSON_EXIF_PREFIJO = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00]);

function bloque(tipo: string, datos: Buffer): Buffer {
    const cab = Buffer.alloc(8);
    cab.write(tipo, 0, 'ascii');
    cab.writeUInt32LE(datos.length, 4);
    return Buffer.concat([cab, datos, datos.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

interface Bloque { tipo: string; datos: Buffer }

function leerBloques(webp: Buffer): Bloque[] {
    if (webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') throw new Error('No es un WebP');
    const lista: Bloque[] = [];
    let i = 12;
    while (i + 8 <= webp.length) {
        const tipo = webp.toString('ascii', i, i + 4);
        const largo = webp.readUInt32LE(i + 4);
        if (i + 8 + largo > webp.length) throw new Error('WebP truncado');
        lista.push({ tipo, datos: webp.subarray(i + 8, i + 8 + largo) });
        i += 8 + largo + (largo % 2);
    }
    return lista;
}

/** Ancho y alto del lienzo (para armar VP8X si el archivo no lo trae). */
function dimensiones(bloques: Bloque[]): { w: number; h: number } {
    for (const b of bloques) {
        if (b.tipo === 'VP8X') return { w: (b.datos.readUIntLE(4, 3)) + 1, h: (b.datos.readUIntLE(7, 3)) + 1 };
        if (b.tipo === 'VP8 ') return { w: b.datos.readUInt16LE(6) & 0x3fff, h: b.datos.readUInt16LE(8) & 0x3fff };
        if (b.tipo === 'VP8L') {
            const v = b.datos.readUInt32LE(1);
            return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 };
        }
    }
    throw new Error('WebP sin imagen');
}

export function ponerMetadatosSticker(webp: Buffer, pack: string, autor: string): Buffer {
    const bloques = leerBloques(webp).filter((b) => b.tipo !== 'EXIF');
    const json = Buffer.from(JSON.stringify({
        'sticker-pack-id': 'asuna-nexus',
        'sticker-pack-name': pack.slice(0, 60),
        'sticker-pack-publisher': autor.slice(0, 60),
        emojis: ['🌹'],
    }), 'utf8');
    const exif = Buffer.concat([JSON_EXIF_PREFIJO, Buffer.alloc(4), Buffer.from([0x16, 0x00, 0x00, 0x00]), json]);
    exif.writeUInt32LE(json.length, 14);

    let vp8x = bloques.find((b) => b.tipo === 'VP8X');
    if (!vp8x) {
        const { w, h } = dimensiones(bloques);
        const d = Buffer.alloc(10);
        d.writeUIntLE(w - 1, 4, 3);
        d.writeUIntLE(h - 1, 7, 3);
        vp8x = { tipo: 'VP8X', datos: d };
        bloques.unshift(vp8x);
    }
    const flags = Buffer.from(vp8x.datos);
    flags[0] = flags[0]! | 0x08; // bit EXIF
    vp8x.datos = flags;
    const cuerpo = Buffer.concat([Buffer.from('WEBP', 'ascii'), ...bloques.map((b) => bloque(b.tipo, b.datos)), bloque('EXIF', exif)]);
    const cab = Buffer.alloc(8);
    cab.write('RIFF', 0, 'ascii');
    cab.writeUInt32LE(cuerpo.length, 4);
    return Buffer.concat([cab, cuerpo]);
}

export function leerMetadatosSticker(webp: Buffer): Record<string, unknown> | null {
    const exif = leerBloques(webp).find((b) => b.tipo === 'EXIF');
    if (!exif) return null;
    const largo = exif.datos.readUInt32LE(14);
    try { return JSON.parse(exif.datos.subarray(22, 22 + largo).toString('utf8')) as Record<string, unknown>; } catch { return null; }
}
