import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MotorMedia } from '../src/media/engine.ts';
import { correr, ErrorMedio, tipoPorFirma } from '../src/media/ffmpeg.ts';
import { leerMetadatosSticker } from '../src/media/webp.ts';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

const gen = (args: string[]) => correr('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args, 'pipe:1'], { timeoutMs: 30_000, maxSalida: 20 * 1048576 });
const png = await gen(['-f', 'lavfi', '-i', 'testsrc=size=640x360', '-frames:v', '1', '-f', 'image2', '-vcodec', 'png']);
const dir = dirTemporal();
const mp4Ruta = path.join(dir, 'v.mp4');
await correr('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=440',
    '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', mp4Ruta], { timeoutMs: 30_000, maxSalida: 1 });
const mp4 = fs.readFileSync(mp4Ruta);

test('reconoce el tipo real por los primeros bytes', () => {
    assert.equal(tipoPorFirma(png), 'png');
    assert.equal(tipoPorFirma(mp4), 'mp4');
    assert.equal(tipoPorFirma(Buffer.from('hola, no soy una imagen')), 'desconocido');
});

test('imagen → sticker WebP 512×512 con pack y autor', async () => {
    const m = new MotorMedia({ dirTemporal: dir });
    const s = await m.sticker(png, 'Mi Pack', 'Ana');
    assert.equal(tipoPorFirma(s), 'webp');
    assert.ok(s.length < 500 * 1024);
    const meta = leerMetadatosSticker(s)!;
    assert.equal(meta['sticker-pack-name'], 'Mi Pack');
    assert.equal(meta['sticker-pack-publisher'], 'Ana');
    const vuelta = await m.aImagen(s);
    assert.equal(tipoPorFirma(vuelta), 'png');
});

test('video → sticker animado y → MP3', async () => {
    const m = new MotorMedia({ dirTemporal: dir });
    const s = await m.sticker(mp4);
    assert.equal(tipoPorFirma(s), 'webp');
    assert.ok(s.includes(Buffer.from('ANIM')), 'es animado');
    const mp3 = await m.aMp3(mp4);
    assert.equal(tipoPorFirma(mp3), 'mp3');
    // Sonido para sticker: Ogg Opus que Baileys acepta (máx. 1 MB y 30 s)
    const sonido = await m.aSonidoSticker(mp4);
    assert.equal(sonido.toString('latin1', 0, 4), 'OggS');
    const { readStickerSound } = await import('baileys/lib/Utils/sticker-sound.js');
    const leido = await readStickerSound(sonido);
    assert.equal(leido.mimetype, 'audio/ogg; codecs=opus');
    assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith('nexus-media-')).length, 0, 'no quedan temporales');
});

test('la misma conversión pedida 5 veces a la vez se hace una sola vez', async () => {
    const m = new MotorMedia({ dirTemporal: dir, concurrencia: 2 });
    const r = await Promise.all(Array.from({ length: 5 }, () => m.sticker(png)));
    assert.equal(new Set(r.map((b) => b.length)).size, 1);
    assert.equal(m.estadisticas.completadas, 1);
});

test('rechaza archivos enormes, formatos raros y links que no son de YouTube', async () => {
    const m = new MotorMedia({ dirTemporal: dir, maxEntradaMB: 1 });
    await assert.rejects(m.sticker(Buffer.alloc(2 * 1048576, 1)), (e: unknown) => e instanceof ErrorMedio && e.codigo === 'tamano');
    await assert.rejects(m.sticker(Buffer.from('texto cualquiera que no es imagen')), (e: unknown) => e instanceof ErrorMedio && e.codigo === 'formato');
    await assert.rejects(m.aImagen(png), (e: unknown) => e instanceof ErrorMedio && e.codigo === 'formato');
    await assert.rejects(m.descargar('https://evil.example/x', 'audio'), (e: unknown) => e instanceof ErrorMedio && e.codigo === 'formato');
});

test('un proceso colgado se mata al vencer el tiempo', async () => {
    const t0 = Date.now();
    await assert.rejects(correr('sleep', ['5'], { timeoutMs: 100, maxSalida: 10 }), (e: unknown) => e instanceof ErrorMedio && e.codigo === 'tiempo');
    assert.ok(Date.now() - t0 < 1000);
    await assert.rejects(correr('no-existe-programa', [], { timeoutMs: 100, maxSalida: 10 }), (e: unknown) => e instanceof ErrorMedio && e.codigo === 'no_instalado');
});

// yt-dlp falso: responde info JSON o "descarga" bytes según los argumentos.
const ytFalso = path.join(dir, 'yt-dlp-falso.sh');
fs.writeFileSync(ytFalso, `#!/bin/sh
for a in "$@"; do if [ "$a" = "--dump-single-json" ]; then
  case "$*" in *larguisima*) echo '{"entries":[{"title":"Larga","duration":99999,"webpage_url":"https://youtu.be/x"}]}';;
  *) echo '{"entries":[{"title":"Canción de prueba","duration":185,"webpage_url":"https://youtu.be/abc"}]}';; esac; exit 0; fi; done
# Forma nueva (una sola llamada): -o <plantilla> y --print after_move:%()j. Lo largo lo descarta --match-filter.
salida=""; prev=""
for a in "$@"; do [ "$prev" = "-o" ] && salida="$a"; prev="$a"; done
if [ -n "$salida" ]; then
  case "$*" in *larguisima*) exit 0;; esac
  case "$*" in *bloqueada*) case "$*" in *player_client*) ;; *) echo 'ERROR: unable to download video data: HTTP Error 403: Forbidden' >&2; exit 1;; esac;; esac
  printf 'ftypM4A audio falso' > "$(dirname "$salida")/archivo.m4a"
  echo '{"title":"Canción de prueba","duration":185,"webpage_url":"https://youtu.be/abc"}'; exit 0
fi
printf 'ftypM4A audio falso'
`, { mode: 0o755 });

test('descarga con yt-dlp (falso): título, duración y límite de duración', async () => {
    const m = new MotorMedia({ dirTemporal: dir, ytdlp: ytFalso, maxDuracionS: 600 });
    const r = await m.descargar('karol g provenza', 'audio');
    assert.equal(r.titulo, 'Canción de prueba');
    assert.equal(r.duracionS, 185);
    assert.ok(r.archivo.length > 0);
    // YouTube da 403: se prueba otra forma de pedirlo y funciona
    assert.equal((await m.descargar('cancion bloqueada', 'audio')).titulo, 'Canción de prueba');
    await assert.rejects(m.descargar('una larguisima', 'audio'), (e: unknown) => e instanceof ErrorMedio && e.codigo === 'tamano');
});

test('#s convierte la foto del mensaje; sin foto explica cómo se usa; #play funciona', async () => {
    const media = new MotorMedia({ dirTemporal: dir, ytdlp: ytFalso });
    const nx = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), REGISTROS, crearLogger('silent'),
        { media, descargador: async () => png });
    const s = new SocketFalso();
    const base = { key: { remoteJid: '573000000050@s.whatsapp.net', fromMe: false }, messageTimestamp: Math.floor(Date.now() / 1000) };
    nx.mensajes.recibir('principal', s, { ...base, key: { ...base.key, id: 'A1' }, message: { imageMessage: { caption: '#s', fileLength: 1000 } } });
    nx.mensajes.recibir('principal', s, { ...base, key: { ...base.key, id: 'A2', remoteJid: '573000000051@s.whatsapp.net' }, message: { conversation: '#s' } });
    nx.mensajes.recibir('principal', s, { ...base, key: { ...base.key, id: 'A3', remoteJid: '573000000052@s.whatsapp.net' }, message: { conversation: '#play karol g' } });
    for (let i = 0; i < 100 && s.enviados.filter((e) => e.contenido.sticker || e.contenido.audio).length < 2; i++) await esperar(50);
    assert.ok(s.enviados.some((e) => Buffer.isBuffer(e.contenido.sticker)), 'mandó el sticker');
    assert.ok(s.enviados.some((e) => Buffer.isBuffer(e.contenido.audio)), 'mandó el audio');
    const textos = s.enviados.map((e) => e.contenido.text).filter(Boolean).join('\n');
    assert.match(textos, /Manda una foto/);
    const iAudio = s.enviados.findIndex((e) => e.contenido.audio);
    const previo = s.enviados[iAudio - 1]!.contenido;
    assert.match(String(previo.caption ?? previo.text), /Canción de prueba/, 'justo antes del audio va la carátula con el título');
    assert.equal(s.enviados[iAudio]!.contenido.contextInfo, undefined, 'el audio va solo, en su propio mensaje');
    await nx.apagar();
});

test('#play: ningún renglón de la carátula es más ancho que el audio, y no lleva link', async () => {
    const { fichaMusica, anchoTexto, ANCHO } = await import('../src/plugins/builtin/descargas.ts');
    const base = { duracionS: 206, vistas: 6_900_000, likes: 33_900, fecha: '20240924', link: 'https://www.youtube.com/watch?v=nbsRgSMzsL4' };
    const f = fichaMusica({ ...base, titulo: 'La Arrolladora Banda El Limón De René Camacho - El Final De Nuestra Historia', canal: 'LatinHype' });
    assert.match(f.replace(/\*\n\*/g, ' '), /La Arrolladora Banda El Limón De René Camacho - El Final De Nuestra Historia/, 'el título sale completo');
    for (const x of ['LatinHype', '3:26', '6.9 M', '33.9 mil', '24/09/2024']) assert.ok(f.includes(x), x);
    assert.doesNotMatch(f, /https?:/);
    const largo = fichaMusica({ ...base, titulo: '*Título* ' + 'PALABRA '.repeat(40) + 'x'.repeat(80), canal: 'Canal '.repeat(20) });
    for (const l of (f + '\n' + largo).split('\n').filter((x) => !/[╭╰]/.test(x))) assert.ok(anchoTexto(l.replace(/[*\uFE0F]/g, '')) <= ANCHO, l);
    assert.match(largo, /…\*/, 'el título larguísimo se corta');
});
