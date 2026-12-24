// Vistas previas: Claude escribe ![qué es](ruta) y el Owner ve la imagen o la página en el chat.
// Se guarda una copia, para que siga ahí aunque Claude cambie o borre la original.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { ErrorHttp } from './comun.ts';

const MB = 1024 * 1024;
const TIPOS = /\.(png|jpe?g|webp|gif|html)$/i;
// Los trozos de código se dejan como están, menos los mensajes de ejemplo de WhatsApp: esos pueden llevar banner.
const PARTES = /(```whatsapp[^\n]*\n)([\s\S]*?)(```|$)|```[\s\S]*?(?:```|$)|`[^`\n]+`|!\[([^\]\n]*)\]\(<?([^)>\n]+)>?\)/g;

export class Muestras {
    readonly #carpeta: string;
    readonly #copia: string;
    readonly #permitidas: string[];
    readonly #max: number;

    /** Solo se muestra lo que está en la copia de trabajo o en las otras carpetas dadas. */
    constructor(carpeta: string, copia: string, otras: string[] = [], max = 80) {
        this.#carpeta = carpeta;
        this.#copia = copia;
        this.#permitidas = [copia, ...otras];
        this.#max = max;
        fs.mkdirSync(carpeta, { recursive: true, mode: 0o700 });
    }

    /** Cambia cada ruta por `muestra:<id>`. Lo que no se pueda mostrar se dice; nunca se queda callado. */
    poner(texto: string): string {
        return texto.replace(PARTES, (todo: string, abre?: string, dentro?: string, cierra?: string, pie?: string, ruta?: string) => {
            if (abre !== undefined) return abre + this.poner(dentro ?? '') + (cierra ?? '');
            if (ruta === undefined || /^https?:/i.test(ruta)) return todo;
            try { return `![${pie ?? ''}](muestra:${this.#guardar(ruta.trim())})`; } catch (e) {
                console.error('taller: vista previa:', e instanceof Error ? e.message : e);
                return `⚠️ No pude mostrar "${path.basename(ruta)}".`;
            }
        });
    }

    async leer(id: string): Promise<{ tipo: string; datos: Buffer }> {
        const ruta = path.join(this.#carpeta, id);
        if (!/^[0-9a-f-]{36}\.[a-z]{3,4}$/.test(id) || !fs.existsSync(ruta)) throw new ErrorHttp(410, 'Esta vista previa ya no está. Pídela otra vez.');
        // La página sale como texto: solo la app la dibuja, y sin internet.
        if (id.endsWith('.html')) return { tipo: 'text/plain; charset=utf-8', datos: fs.readFileSync(ruta) };
        try {
            // Se dibuja de nuevo: si no era una imagen de verdad, no sale nada.
            return { tipo: 'image/webp', datos: await sharp(ruta, { limitInputPixels: 60_000_000 }).rotate().resize(2160, 4096, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 88 }).toBuffer() };
        } catch { throw new ErrorHttp(415, 'Esa imagen está dañada. Pídela otra vez.'); }
    }

    #guardar(pedida: string): string {
        const real = fs.realpathSync(path.resolve(this.#copia, pedida));
        const ext = TIPOS.exec(real)?.[1]?.toLowerCase();
        if (!ext) throw new Error('no es una imagen ni una página');
        if (!this.#permitidas.some((c) => fs.existsSync(c) && real.startsWith(fs.realpathSync(c) + path.sep))) throw new Error('está fuera de las carpetas permitidas');
        const s = fs.statSync(real);
        if (!s.isFile() || s.size > (ext === 'html' ? 3 : 20) * MB) throw new Error('es muy grande');
        const id = `${crypto.randomUUID()}.${ext}`;
        fs.copyFileSync(real, path.join(this.#carpeta, id));
        fs.chmodSync(path.join(this.#carpeta, id), 0o600);
        const viejas = fs.readdirSync(this.#carpeta).map((f) => ({ f, t: fs.statSync(path.join(this.#carpeta, f)).ctimeMs })).sort((a, b) => b.t - a.t).slice(this.#max);
        for (const v of viejas) fs.rmSync(path.join(this.#carpeta, v.f), { force: true });
        return id;
    }
}
