import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { execFileSync } from 'node:child_process';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { sha256 } from '../src/admin/auth.ts';
import { Adjuntos, claseDe, nombreSeguro } from '../src/taller/adjuntos.ts';
import { cambioDe, Conversacion, edicionLibre, siemprePreguntar, type Evento } from '../src/taller/claude.ts';
import { Codigo, lineaRegistro } from '../src/taller/codigo.ts';
import { Consumo } from '../src/taller/consumo.ts';
import { Equipo } from '../src/taller/equipo.ts';
import { Muestras } from '../src/taller/muestras.ts';
import { crearTaller } from '../src/taller/servidor.ts';

const FALSO = path.join(import.meta.dirname, 'recursos/claude-falso.mjs');
const CLAVE = 'clave-de-prueba';

function carpeta(): string {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'taller-'));
    process.once('exit', () => fs.rmSync(d, { recursive: true, force: true }));
    return d;
}
function crear(t: TestContext, dir: string, mas: { mostrar?: (t: string) => string } = {}): Conversacion {
    const copia = path.join(dir, 'copia');
    fs.mkdirSync(copia, { recursive: true });
    const c = new Conversacion({ programa: [process.execPath, FALSO], copia, datos: path.join(dir, 'datos'), instrucciones: 'x', ...mas });
    t.after(() => c.cerrar());
    return c;
}
function esperar(c: Conversacion, tipo: string): Promise<Evento> {
    return new Promise((si, no) => {
        const r = setTimeout(() => no(new Error(`no llegó ${tipo}`)), 8000);
        const f = (e: Evento) => { if (e.tipo === tipo) { clearTimeout(r); c.off('evento', f); si(e); } };
        c.on('evento', f);
    });
}
const quieto = async (c: Conversacion) => { while (c.trabajando) await new Promise((r) => c.once('estado', r)); };
const decir = (c: Conversacion, texto: string, tipo = 'claude') => { const p = esperar(c, tipo); c.enviar(texto); return p; };

test('taller: responde, no pasa claves a Claude y retoma la misma conversación', async (t) => {
    const dir = carpeta();
    process.env.TALLER_CLAVE_HASH = 'secreto';
    t.after(() => { delete process.env.TALLER_CLAVE_HASH; });
    const a = crear(t, dir);
    assert.equal((await decir(a, 'hola')).texto, 'sesion-1|text|sin-clave|nueva');
    await quieto(a);
    a.cerrar();
    const b = crear(t, dir);
    assert.deepEqual(b.desde(0).map((e) => e.tipo), ['usuario', 'claude', 'turno']);
    assert.equal((await decir(b, 'hola')).texto, 'sesion-1|text|sin-clave|sigue');
    b.nueva();
    assert.match(String((await decir(b, 'hola')).texto), /nueva$/);
});

test('taller: un comando no se ejecuta sin aprobar, y solo vale una respuesta', async (t) => {
    const dir = carpeta(), c = crear(t, dir), f = path.join(dir, 'x');
    const p = await decir(c, `comando ${f}`, 'permiso');
    assert.equal(p.detalle, `touch ${f}`);
    assert.equal(fs.existsSync(f), false);
    let fin = esperar(c, 'claude');
    assert.equal(c.responder(String(p.id), false), true);
    assert.equal((await fin).texto, 'rechazado');
    assert.equal(c.responder(String(p.id), true), false);
    assert.equal(fs.existsSync(f), false);
    const q = await decir(c, `comando ${f}`, 'permiso');
    fin = esperar(c, 'claude');
    c.responder(String(q.id), true);
    assert.equal((await fin).texto, 'permitido');
    assert.equal(fs.existsSync(f), true);
});

test('taller: solo se edita sin preguntar dentro de la copia', async (t) => {
    const dir = carpeta(), c = crear(t, dir), copia = path.join(dir, 'copia');
    fs.mkdirSync(path.join(dir, 'vivo'));
    fs.symlinkSync(path.join(dir, 'vivo'), path.join(copia, 'enlace'));
    fs.symlinkSync(path.join(dir, 'no-existe'), path.join(copia, 'roto'));
    const libre = (f: string, h = 'Write') => edicionLibre(copia, h, { file_path: f });
    assert.equal(libre(path.join(copia, 'src/nuevo/a.ts')), true);
    for (const f of ['../vivo/a', 'enlace/a', 'roto', 'roto/a', '.git/hooks/x', '.claude/settings.json', 'node_modules/a', '.']) assert.equal(libre(path.join(copia, f)), false, f);
    assert.equal(libre('src/a.ts'), false);
    assert.equal(libre(path.join(copia, 'a'), 'Bash'), false);
    assert.equal((await decir(c, `editar ${copia}/a.ts`)).texto, 'permitido');
    await decir(c, `editar ${dir}/vivo/a.ts`, 'permiso');
    assert.equal(c.pendientes.length, 1);
});

test('taller: si Claude se cae avisa y sigue; lo pendiente al reiniciar queda rechazado', async (t) => {
    const dir = carpeta(), c = crear(t, dir);
    await decir(c, 'caer', 'error');
    assert.equal(c.trabajando, false);
    assert.match(String((await decir(c, 'hola')).texto), /sesion-1/);
    await decir(c, `comando ${dir}/x`, 'permiso');
    // Corte de golpe: el historial se queda con el permiso abierto.
    const otro = crear(t, dir);
    assert.equal(otro.pendientes.length, 0);
    assert.deepEqual([otro.desde(0).at(-1)?.tipo, otro.desde(0).at(-1)?.si], ['permiso_respuesta', false]);
    assert.equal(fs.existsSync(path.join(dir, 'x')), false);
});

test('taller: el botón de parar rechaza lo pendiente y termina el turno', async (t) => {
    const dir = carpeta(), c = crear(t, dir);
    await decir(c, `comando ${dir}/x`, 'permiso');
    assert.equal(c.parar(), true);
    assert.equal(c.pendientes.length, 0);
    while (c.trabajando) await new Promise((r) => c.once('estado', r));
    assert.equal(fs.existsSync(path.join(dir, 'x')), false);
    assert.equal(c.parar(), false);
});

test('taller: modelo, esfuerzo y modo cambian en vivo y se conservan', async (t) => {
    const dir = carpeta(), c = crear(t, dir);
    assert.equal((await decir(c, 'ajustes')).texto, 'default|-|default');
    await quieto(c);
    await c.catalogo();
    await c.ajustar({ modelo: 'haiku', esfuerzo: 'high', modo: 'auto' });
    assert.equal((await decir(c, 'ajustes')).texto, 'haiku|high|auto');
    await assert.rejects(c.ajustar({ modelo: 'inventado' }), /no está disponible/);
    await assert.rejects(c.ajustar({ esfuerzo: 'infinito' }), /no existe/);
    await assert.rejects(c.ajustar({ modo: 'bypassPermissions' }), /no existe/);
    await quieto(c);
    c.cerrar();
    const otro = crear(t, dir);
    assert.equal((await decir(otro, 'ajustes')).texto, 'haiku|high|auto');
    // Al aprobar un plan, Claude cambia de modo solo y la app se entera.
    await quieto(otro);
    await otro.ajustar({ modo: 'plan' });
    const p = await decir(otro, 'plan', 'plan');
    assert.equal(p.texto, '# Paso 1');
    const fin = esperar(otro, 'claude');
    otro.responder(String(p.id), true);
    await fin;
    assert.equal(otro.ajustes.modo, 'default');
});

test('taller: el modelo elegido se guarda aunque Claude se cierre en ese momento', async (t) => {
    const dir = carpeta(), c = crear(t, dir);
    await c.catalogo();
    const cambio = c.ajustar({ modelo: 'haiku', esfuerzo: 'high' });
    c.cerrar();
    assert.equal((await cambio).modelo, 'haiku');
    assert.equal((await decir(c, 'ajustes')).texto, 'haiku|high|default');
    await quieto(c);
    c.nueva();
    assert.equal((await decir(crear(t, dir), 'ajustes')).texto, 'haiku|high|default');
});

test('taller: "sí, siempre" recuerda solo ese comando, y se puede quitar', async (t) => {
    const dir = carpeta(), c = crear(t, dir), leer = () => fs.readFileSync(path.join(dir, 'recordado'), 'utf8').trim().split('\n').map((x) => JSON.parse(x) as unknown);
    const pedir = async (mensaje: string, siempre: boolean) => {
        const p = await decir(c, mensaje, 'permiso'), fin = esperar(c, 'claude');
        c.responder(String(p.id), true, undefined, siempre);
        await fin; await quieto(c);
        return p;
    };
    assert.equal((await pedir('comando uno', true)).siempre, 'touch uno');
    await pedir('comando dos', false);
    assert.equal((await pedir('comando sinsiempre', true)).siempre, '');
    // Nunca se guarda la herramienta entera ni un cambio de modo, y queda solo en la copia.
    assert.deepEqual(leer(), [[{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'touch uno' }], behavior: 'allow', destination: 'localSettings' }], null, null]);
    const copia = path.join(dir, 'copia'), e = new Equipo({ programa: [], copia }), f = path.join(copia, '.claude/settings.local.json');
    fs.mkdirSync(path.dirname(f));
    fs.writeFileSync(f, JSON.stringify({ permissions: { allow: ['Bash(touch uno)', 'Bash(b)'], deny: ['Agent(x)'] } }));
    assert.deepEqual(e.lista(await c.catalogo()).permisos, ['Bash(touch uno)', 'Bash(b)']);
    await e.olvidar('Bash(touch uno)');
    assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { permissions: { allow: ['Bash(b)'], deny: ['Agent(x)'] } });
    await assert.rejects(e.olvidar('Bash(touch uno)'), /ya no está/);
});

test('taller: las preguntas de Claude se contestan completas', async (t) => {
    const c = crear(t, carpeta());
    const p = await decir(c, 'pregunta', 'pregunta');
    assert.deepEqual(p.preguntas, [{ pregunta: '¿Color?', tema: 'Color', varias: false, opciones: [{ nombre: 'Rojo', explica: 'vivo' }, { nombre: 'Azul', explica: 'frío' }] }]);
    assert.throws(() => c.responder(String(p.id), true, {}), /Falta contestar/);
    assert.equal(c.pendientes.length, 1);
    const fin = esperar(c, 'claude');
    assert.equal(c.responder(String(p.id), true, { '¿Color?': 'Azul', colado: 'x' }), true);
    assert.equal((await fin).texto, '{"¿Color?":"Azul"}');
});

test('taller: la vista previa de una opción sale en el chat antes de la pregunta', async (t) => {
    const c = crear(t, carpeta(), { mostrar: (x: string) => x.replace('(p.html)', '(muestra:1.html)') });
    await decir(c, 'pregunta con vista', 'pregunta');
    assert.deepEqual(c.desde(0).slice(1).map((e) => e.texto ?? e.tipo), ['**Rojo**\n![rojo](muestra:1.html)', 'pregunta']);
});

test('taller: se ve lo que hace y lo que salió, sin la charla interna de los agentes', async (t) => {
    const c = crear(t, carpeta());
    await decir(c, 'trabajar');
    await quieto(c);
    const [a, b, r, texto] = c.desde(0).slice(1);
    assert.deepEqual([a!.tipo, a!.herramienta, a!.detalle, a!.titulo, a!.padre], ['accion', 'Bash', 'npm test', 'Probar', undefined]);
    assert.deepEqual([b!.tipo, b!.detalle, b!.padre], ['accion', '/a', 't1']);
    assert.deepEqual([r!.tipo, r!.id, r!.error], ['resultado', 't1', true]);
    assert.match(String(r!.salida), /^inicio[^]*…[^]*final$/);
    assert.ok(String(r!.salida).length < 1300);
    assert.equal(texto!.texto, 'listo');
    assert.equal((await decir(c, 'mudo')).texto, 'respuesta suelta');
    assert.equal(cambioDe('Edit', { old_string: 'a\nb\nc', new_string: 'a\nB\nc', replace_all: true }), '@@ en todas las partes donde aparece @@\n a\n-b\n+B\n c');
    assert.equal(cambioDe('Edit', { old_string: 'a\na', new_string: 'a' }), ' a\n-a');
});

test('taller: los tokens se cuentan una sola vez, también al retomar', async (t) => {
    const dir = carpeta(), c = crear(t, dir);
    await decir(c, 'uno'); await quieto(c);
    await decir(c, 'dos'); await quieto(c);
    assert.deepEqual(c.consumo.resumen().conversacion, { entrada: 210, salida: 20, cache: 2000, usd: 1 });
    c.cerrar();
    const b = crear(t, dir);
    await decir(b, 'tres'); await quieto(b);
    assert.deepEqual(b.consumo.resumen().conversacion, { entrada: 315, salida: 30, cache: 3000, usd: 1.5 });
    assert.deepEqual(b.desde(0).at(-1)?.tokens, { entrada: 105, salida: 10, cache: 1000, usd: 0.5 });
    b.nueva();
    assert.equal(b.consumo.resumen().conversacion.salida, 0);
    assert.equal(b.consumo.resumen().hoy.salida, 30);
    // Si el contador de Claude vuelve a empezar, no se resta ni se pierde nada.
    const k = new Consumo(path.join(dir, 'k.json')), uso = (n: number) => ({ m: { inputTokens: n, outputTokens: n } });
    k.anotar('s', uso(50)); k.anotar('s', uso(20)); k.anotar('otra', uso(30));
    assert.equal(k.resumen().hoy.entrada, 100);
});

test('taller: skills, agentes y plugins se encienden y apagan solo en la copia', async (t) => {
    const dir = carpeta(), c = crear(t, dir), copia = path.join(dir, 'copia'), f = path.join(copia, '.claude/settings.local.json');
    const e = new Equipo({ programa: [process.execPath, FALSO], copia });
    const k = await c.catalogo();
    const catalogo = fs.readFileSync(path.join(dir, 'datos/catalogo.json'), 'utf8');
    assert.equal(catalogo.includes('privado@ejemplo.com'), false);
    fs.mkdirSync(path.dirname(f));
    fs.writeFileSync(f, JSON.stringify({ enabledPlugins: { a: true }, permissions: { allow: ['x'] } }));
    await Promise.all([e.skill('pdf', false), e.agente('Explore', false)]);
    assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { enabledPlugins: { a: true }, permissions: { allow: ['x'], deny: ['Agent(Explore)'] }, skillOverrides: { pdf: 'off' } });
    c.renovar();
    // Claude ya no la nombra, pero la app la sigue mostrando apagada.
    const l = e.lista(await c.catalogo(true)) as { skills: Record<string, unknown>[]; agentes: Record<string, unknown>[] };
    assert.deepEqual(l.skills.map((x) => [x.nombre, x.encendida, x.plugin]), [['caveman:caveman', true, 'caveman'], ['pdf', false, '']]);
    assert.deepEqual(l.agentes.map((x) => [x.nombre, x.encendido]), [['Explore', false], ['caveman:rev', true]]);
    await e.skill('pdf', true); await e.agente('Explore', true);
    assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { enabledPlugins: { a: true }, permissions: { allow: ['x'], deny: [] }, skillOverrides: {} });
    assert.equal(k.modelos[1]?.id, 'haiku');

    assert.deepEqual((await e.plugins()).map((p) => [p.id, p.propio]), [['caveman@synced', false]]);
    assert.deepEqual((await e.buscar('PRUEBAS')).map((p) => p.id), ['mucho@tienda', 'poco@tienda']);
    await e.plugin('instalar', 'nuevo@tienda');
    assert.deepEqual((await e.plugins()).at(-1), { id: 'nuevo@tienda', version: '2', encendido: true, propio: true });
    await e.plugin('apagar', 'caveman@synced');
    await assert.rejects(e.plugin('quitar', 'caveman@synced'), /viene con tu cuenta/);
    await assert.rejects(e.plugin('instalar', 'falla@tienda'), /no se encontró/);
    for (const id of ['--scope@x', 'a b@x', 'a@x --user', 'a']) assert.throws(() => e.plugin('instalar', id), /inválido/, id);
    assert.throws(() => e.plugin('constructor', 'a@b'), /inválido/);
    await e.tienda('https://github.com/alguien/cosas');
    for (const x of ['/etc', '../x', 'https://otro.com/a/b', '-a/b']) assert.throws(() => e.tienda(x), /dueño/, x);
    const ordenes = fs.readFileSync(path.join(dir, 'plugins.log'), 'utf8').split('\n').filter((x) => x && !x.includes(' list'));
    assert.deepEqual(ordenes, ['plugin install nuevo@tienda --scope local', 'plugin disable caveman@synced --scope local', 'plugin install falla@tienda --scope local', 'plugin marketplace add alguien/cosas --scope local']);
    // Un archivo dañado se avisa; no se borra.
    fs.writeFileSync(f, '{mal');
    await assert.rejects(e.skill('pdf', false), /dañado/);
    assert.equal(fs.readFileSync(f, 'utf8'), '{mal');
});

test('taller: cada plan mueve los interruptores y respeta los permisos guardados', async (t) => {
    const dir = carpeta(), copia = path.join(dir, 'copia'), f = path.join(copia, '.claude/settings.local.json');
    crear(t, dir);
    const e = new Equipo({ programa: [process.execPath, FALSO], copia });
    const s = (nombre: string, origen: string) => ({ nombre, origen, descripcion: '', tokens: 1 });
    const k = {
        modelos: [], comandos: [], skills: [s('pdf', 'syncedSkills'), s('safety-guard', 'userSettings'), s('simplify', 'built-in'), s('caveman:x', 'plugin')],
        agentes: [s('Explore', ''), s('medico-bot', 'userSettings'), s('otro', 'userSettings'), s('caveman:rev', 'plugin')],
    };
    const leer = () => JSON.parse(fs.readFileSync(f, 'utf8')) as Record<string, unknown>;
    fs.mkdirSync(path.dirname(f));
    fs.writeFileSync(f, JSON.stringify({ otra: 1, permissions: { allow: ['x'], deny: ['Bash(malo)', 'Agent(Explore)'] }, skillOverrides: { simplify: 'off' } }));
    await e.plan('medio', k);
    assert.deepEqual(leer(), { otra: 1, permissions: { allow: ['x'], deny: ['Bash(malo)', 'Agent(otro)'] }, skillOverrides: { pdf: 'off' }, enabledPlugins: { 'caveman@synced': false } });
    // Lo de un plugin apagado también se ve apagado.
    assert.deepEqual((e.lista(k) as { skills: { encendida: boolean }[] }).skills.map((x) => x.encendida), [false, true, true, false]);
    await e.plan('original', k);
    assert.deepEqual(leer(), { otra: 1, permissions: { allow: ['x'], deny: ['Bash(malo)', 'Agent(medico-bot)', 'Agent(otro)'] }, skillOverrides: { pdf: 'off', 'safety-guard': 'off' }, enabledPlugins: { 'caveman@synced': false } });
    await e.plan('completo', k);
    assert.deepEqual(leer(), { otra: 1, permissions: { allow: ['x'], deny: ['Bash(malo)'] }, skillOverrides: {}, enabledPlugins: { 'caveman@synced': true } });
});

test('taller: las conexiones se manejan sin mostrar sus claves', async (t) => {
    const c = crear(t, carpeta());
    assert.deepEqual(await c.conexiones(), [{ nombre: 'serena', estado: 'connected', origen: 'user' }]);
    await c.conexion('serena', 'apagar');
    assert.equal((await c.conexiones())[0]?.estado, 'disabled');
    await assert.rejects(c.conexion('otra', 'apagar'), /no existe/);
    assert.equal(c.trabajando, false);
    assert.equal(c.desde(0).length, 0);
});

test('taller: el código se mira sin salir de la copia', async () => {
    const dir = carpeta(), copia = path.join(dir, 'copia');
    fs.mkdirSync(copia);
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', ...a], { cwd: copia, stdio: 'pipe' });
    git('init', '-q', '-b', 'vivo');
    fs.writeFileSync(path.join(copia, 'a ñ.ts'), 'uno\ndos\n'); fs.writeFileSync(path.join(copia, '.gitignore'), 'clave\n'); fs.writeFileSync(path.join(copia, 'clave'), 'secreto');
    fs.writeFileSync(path.join(dir, 'fuera'), 'secreto');
    fs.symlinkSync(path.join(dir, 'fuera'), path.join(copia, 'enlace'));
    git('add', '.'); git('commit', '-q', '-m', 'x'); git('checkout', '-q', '-b', 'taller');
    fs.writeFileSync(path.join(copia, 'a ñ.ts'), 'uno\nDOS\n'); fs.writeFileSync(path.join(copia, 'nuevo.ts'), 'hola'); fs.writeFileSync(path.join(copia, 'bin'), Buffer.from([1, 0, 2]));
    const k = new Codigo(copia, 'vivo');
    assert.deepEqual(await k.cambios(), { rama: 'taller', archivos: [{ ruta: 'a ñ.ts', mas: 1, menos: 1, nuevo: false }, { ruta: 'bin', mas: 0, menos: 0, nuevo: true }, { ruta: 'nuevo.ts', mas: 0, menos: 0, nuevo: true }] });
    assert.match((await k.cambio('a ñ.ts')).texto, /-dos\n\+DOS/);
    assert.equal((await k.cambio('nuevo.ts')).texto, '+hola');
    assert.equal((await k.archivo('a ñ.ts')).texto, 'uno\nDOS\n');
    for (const x of ['clave', '../fuera', '/etc/passwd', '.git/config', 'enlace', 'bin']) await assert.rejects(k.archivo(x), x);
    assert.deepEqual(lineaRegistro('{"level":50,"time":5,"msg":"falló","sesion":"573001112233"}'), { t: 5, nivel: 'error', texto: 'falló' });
    assert.equal(lineaRegistro(' '), null);
});

test('taller: adjuntos: fotos y videos se ven, lo demás se guarda, y hay límites', async () => {
    const dir = carpeta(), a = new Adjuntos(path.join(dir, 'a'), { archivo: 300_000, libre: 0 });
    const subir = (nombre: string, b: Buffer, largo = b.length) => a.guardar(nombre, Readable.from([b]), largo);
    const jpg = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: 'red' } }).jpeg().toBuffer();
    const foto = await subir('../../mi foto.JPG', jpg);
    assert.deepEqual([foto.nombre, foto.clase], ['_.._mi foto.JPG', 'foto']);
    const lista = await a.preparar(foto.id);
    const datos = (lista.bloques[0] as { source: { data: string } }).source.data;
    assert.equal((await sharp(Buffer.from(datos, 'base64')).metadata()).width, 1568);
    assert.equal((await sharp(Buffer.from(lista.ficha.mini!, 'base64')).metadata()).width, 200);

    const v = path.join(dir, 'v.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=3:s=320x240:r=10', '-pix_fmt', 'yuv420p', v]);
    const video = await a.preparar((await subir('v.mp4', fs.readFileSync(v))).id);
    assert.deepEqual(video.bloques.map((b) => (b as { type: string }).type), ['image', 'image', 'text']);
    assert.match(JSON.stringify(video.bloques.at(-1)), /video de 3 s.*0\.8, 2\.3.*sonido no lo puedes oír/);

    // Dañado o de otro tipo: Claude recibe la ruta, nunca se rompe el mensaje.
    assert.equal((await a.preparar((await subir('mala.png', Buffer.from('no soy foto'))).id)).ficha.clase, 'archivo');
    const doc = await a.preparar((await subir('lista.pdf', Buffer.from('%PDF'))).id);
    assert.match(JSON.stringify(doc.bloques), /lista\.pdf, 1 KB, en \//);

    const antes = fs.readdirSync(a.carpeta).length;
    await assert.rejects(subir('g.bin', Buffer.alloc(10), 400_000), /Máximo/);
    await assert.rejects(subir('g.bin', Buffer.alloc(400_000), 0), /Máximo/); // mintió en el tamaño
    await assert.rejects(subir('vacio.txt', Buffer.alloc(0)), /vacío/);
    assert.equal(fs.readdirSync(a.carpeta).length, antes);
    await assert.rejects(a.preparar('../../etc'), /ya no está/);
    const viejo = path.join(a.carpeta, foto.id), hace = new Date(Date.now() - 15 * 24 * 3600_000);
    fs.utimesSync(viejo, hace, hace);
    await subir('otro.txt', Buffer.from('x'));
    assert.equal(fs.existsSync(viejo), false);
    await assert.rejects(new Adjuntos(a.carpeta, { archivo: 300_000, libre: 0, total: 300_000 }).guardar('x', Readable.from([Buffer.from('x')]), 1), /recientes/);
    assert.equal(nombreSeguro('..'), 'archivo');
    assert.equal(claseDe('nota.OPUS'), 'audio');
});

test('taller: las vistas previas solo muestran imágenes y páginas de las carpetas permitidas', async (t) => {
    const dir = carpeta(), copia = path.join(dir, 'copia'), fuera = path.join(dir, 'fuera');
    fs.mkdirSync(copia); fs.mkdirSync(fuera);
    const png = await sharp({ create: { width: 3000, height: 30, channels: 3, background: 'red' } }).png().toBuffer();
    for (const f of [path.join(copia, 'a b.png'), path.join(fuera, 'x.png')]) fs.writeFileSync(f, png);
    fs.writeFileSync(path.join(copia, 'p.html'), '<h1>hola</h1>');
    fs.writeFileSync(path.join(copia, 'clave.txt'), 'secreto');
    fs.writeFileSync(path.join(copia, 'falsa.png'), 'secreto');
    fs.symlinkSync(path.join(fuera, 'x.png'), path.join(copia, 'enlace.png'));
    fs.symlinkSync(path.join(copia, 'clave.txt'), path.join(copia, 'disfraz.png'));
    const m = new Muestras(path.join(dir, 'm'), copia, [], 4);
    const id = (x: string) => /\(muestra:([^)]+)\)/.exec(x)?.[1] ?? '';

    const uno = m.poner('Así queda:\n![Menú](a b.png)\n¿Te gusta?');
    assert.match(uno, /^Así queda:\n!\[Menú\]\(muestra:[0-9a-f-]{36}\.png\)\n¿Te gusta\?$/);
    fs.rmSync(path.join(copia, 'a b.png'));
    const img = await m.leer(id(uno));
    assert.equal(img.tipo, 'image/webp');
    assert.equal((await sharp(img.datos).metadata()).width, 2160);
    const pagina = await m.leer(id(m.poner('![web](./p.html)')));
    assert.deepEqual([pagina.tipo, pagina.datos.toString()], ['text/plain; charset=utf-8', '<h1>hola</h1>']);

    for (const r of ['../fuera/x.png', path.join(fuera, 'x.png'), 'enlace.png', 'disfraz.png', 'clave.txt', 'no-existe.png', '/etc/passwd']) assert.match(m.poner(`![x](${r})`), /^⚠️ No pude mostrar/, r);
    await assert.rejects(m.leer(id(m.poner('![x](falsa.png)'))), /dañada/);
    for (const r of ['', '..', '../m/x.png', `${'a'.repeat(36)}.png`]) await assert.rejects(m.leer(r), /ya no está/, r);

    // El código se deja igual; el mensaje de WhatsApp sí puede llevar banner.
    for (const x of ['```md\n![x](p.html)\n```', 'usa `![x](p.html)`', '![x](https://a.co/b.png)']) assert.equal(m.poner(x), x);
    assert.match(m.poner('```whatsapp Opción 1\n![b](p.html)\n*Hola*\n```\nfin'), /^```whatsapp Opción 1\n!\[b\]\(muestra:.+\)\n\*Hola\*\n```\nfin$/);
    for (let i = 0; i < 6; i++) m.poner('![x](p.html)');
    assert.equal(fs.readdirSync(path.join(dir, 'm')).length, 4);

    const c = new Conversacion({ programa: [process.execPath, FALSO], copia, datos: path.join(dir, 'datos'), instrucciones: 'x', mostrar: (x) => m.poner(x) });
    t.after(() => c.cerrar());
    assert.match(String((await decir(c, 'muestra ![web](p.html)')).texto), /^!\[web\]\(muestra:/);
    assert.ok(!fs.readFileSync(path.join(dir, 'datos/historial.jsonl'), 'utf8').includes('"claude","texto":"![web](p.html)'));
});

test('taller: el uso de la sesión actual sigue ahí después de reiniciar', async (t) => {
    const dir = carpeta(), c = crear(t, dir);
    assert.equal(c.uso, null);
    await decir(c, 'limites');
    c.cerrar();
    const otra = crear(t, dir);
    assert.deepEqual([otra.uso, otra.semana], [{ porcentaje: 42, vuelve: 1900000000 }, { porcentaje: 18, vuelve: 1900500000 }]);
});

test('taller: la puerta exige clave, frena intentos y permite cerrar todos los teléfonos', async (t) => {
    const dir = carpeta(), c = crear(t, dir);
    const copia = path.join(dir, 'copia'), muestras = new Muestras(path.join(dir, 'datos/muestras'), copia);
    const s = crearTaller({
        claveHash: sha256(CLAVE), datos: path.join(dir, 'datos'), conversacion: c, estadoBot: async () => ({ encendido: true }), registro: async () => [], app: dir,
        equipo: new Equipo({ programa: [process.execPath, FALSO], copia }), codigo: new Codigo(copia, 'x'), adjuntos: new Adjuntos(path.join(dir, 'datos/adjuntos'), { libre: 0 }), muestras,
    });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    t.after(() => { s.closeAllConnections(); s.close(); });
    const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}/taller/`;
    const post = (r: string, b: unknown, token = '', ip = '1.1.1.1') => fetch(url + r, { method: 'POST', body: JSON.stringify(b), headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': ip } });
    for (const r of ['mensaje', 'permiso', 'parar', 'nueva', 'salir', 'adjunto', 'ajustes', 'plan', 'skill', 'agente', 'olvidar', 'plugins', 'conexiones']) assert.equal((await post(r, { texto: 'hola' })).status, 401, r);
    for (const r of ['eventos', 'bot', 'consumo', 'equipo', 'plugins', 'conexiones', 'cambios', 'cambio?ruta=a', 'archivos', 'archivo?ruta=a', 'registro', 'aldia', 'muestra?id=a']) assert.equal((await fetch(url + r)).status, 401, r);
    assert.equal((await post('entrar', { clave: 'mala' })).status, 401);
    const { token } = await (await post('entrar', { clave: CLAVE, dispositivo: 'cel' })).json() as { token: string };
    assert.equal(fs.readFileSync(path.join(dir, 'datos/dispositivos.json'), 'utf8').includes(token), false);

    const ev = await fetch(`${url}eventos?desde=0`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(ev.headers.get('content-encoding'), 'identity'); // comprimido, Caddy lo retiene y la app no conecta
    const lector = ev.body!.pipeThrough(new TextDecoderStream()).getReader();
    let visto = '';
    const hasta = async (x: string) => { while (!visto.includes(x)) { const r = await lector.read(); if (r.done) throw new Error('cortado'); visto += r.value; } };
    await hasta('event: historial');
    // Sin conexión en vivo, la app se pone al día con una respuesta corta.
    const alDia = await (await fetch(`${url}aldia?desde=0`, { headers: { authorization: `Bearer ${token}` } })).json() as { historial: { eventos: unknown[]; primero: number }; estado: { trabajando: boolean } };
    assert.deepEqual([alDia.historial.eventos.length, alDia.estado.trabajando], [c.desde(0).length, false]);
    const jpg = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'red' } }).jpeg().toBuffer();
    const subido = await (await fetch(`${url}adjunto?nombre=${encodeURIComponent('año.jpg')}`, { method: 'POST', body: new Uint8Array(jpg), headers: { authorization: `Bearer ${token}` } })).json() as { id: string; nombre: string };
    assert.equal(subido.nombre, 'año.jpg');
    assert.equal((await post('mensaje', { texto: 'mira', adjuntos: [subido.id] }, token)).status, 200);
    await hasta('sesion-1|image|');
    assert.ok(visto.includes('event: parcial'));
    assert.equal((await post('mensaje', { adjuntos: ['../../../etc/passwd'] }, token)).status, 410);

    // Un plan cambia equipo, conexiones y esfuerzo; mover algo a mano lo deja "a tu manera".
    while (c.trabajando) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await post('plan', { plan: 'constructor' }, token)).status, 400);
    await c.ajustar({ modelo: 'haiku' });
    assert.deepEqual(await (await post('plan', { plan: 'original' }, token)).json(), { ...c.ajustes, plan: 'original', esfuerzo: '' });
    assert.equal((await c.conexiones())[0]?.estado, 'disabled');
    assert.equal(((await (await post('plan', { plan: 'completo' }, token)).json()) as { esfuerzo: string }).esfuerzo, 'high');
    assert.equal((await c.conexiones())[0]?.estado, 'connected');
    // Una conexión terca no hace perder el plan elegido.
    fs.writeFileSync(path.join(copia, '../terca'), '');
    const aMedias = await post('plan', { plan: 'medio' }, token);
    assert.equal(aMedias.status, 502);
    assert.match(((await aMedias.json()) as { error: string }).error, /quedó guardado.*serena/);
    assert.equal(c.ajustes.plan, 'medio');
    fs.rmSync(path.join(copia, '../terca'));
    assert.equal(((await (await post('plan', { plan: 'medio' }, token)).json()) as { plan: string }).plan, 'medio');
    assert.equal((await post('skill', { nombre: 'pdf', encender: false }, token)).status, 200);
    assert.equal(c.ajustes.plan, '');
    assert.equal((await post('mensaje', { adjuntos: Array(11).fill(subido.id) }, token)).status, 400);
    assert.equal((await post('skill', { nombre: 'inventada', encender: false }, token)).status, 404);
    assert.equal((await post('skill', { nombre: 'caveman:caveman', encender: false }, token)).status, 409);
    assert.equal((await post('skill', { nombre: 'pdf', encender: false }, token)).status, 200);
    const equipo = await (await fetch(`${url}equipo`, { headers: { authorization: `Bearer ${token}` } })).json() as { skills: { nombre: string; encendida: boolean }[] };
    assert.equal(equipo.skills.find((x) => x.nombre === 'pdf')?.encendida, false);
    const vista = (id: string) => fetch(`${url}muestra?id=${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${token}` } });
    fs.writeFileSync(path.join(copia, 'v.jpg'), jpg);
    const v = await vista(/muestra:([^)]+)/.exec(muestras.poner('![v](v.jpg)'))![1]!);
    assert.deepEqual([v.status, v.headers.get('content-type'), v.headers.get('x-content-type-options')], [200, 'image/webp', 'nosniff']);
    assert.equal((await vista('../dispositivos.json')).status, 410);
    assert.equal((await post('ajustes', { modo: 'auto' }, token)).status, 200);
    assert.equal((await post('ajustes', { modo: 'bypassPermissions' }, token)).status, 400);
    assert.equal((await post('conexiones', { nombre: 'serena', accion: 'borrar' }, token)).status, 400);
    assert.equal((await post('mensaje', { texto: ' ' }, token)).status, 400);
    assert.equal((await post('permiso', { id: 'nada', si: true }, token)).status, 409);

    // Cambiar el principio de la cabecera no evita el freno: cuenta la última IP, la que pone Caddy.
    const codigos: number[] = [];
    for (let i = 0; i < 7; i++) codigos.push((await post('entrar', { clave: 'mala' }, '', `9.9.9.${i}, 2.2.2.2`)).status);
    assert.deepEqual(codigos, [401, 401, 401, 401, 401, 429, 429]);
    assert.equal((await post('salir', { todos: true }, token)).status, 200);
    assert.equal((await post('mensaje', { texto: 'hola' }, token)).status, 401);
});

test('taller: tocar el bot en vivo, publicar la app o leer claves siempre pide permiso', () => {
    const r = siemprePreguntar('/opt/asuna-nexus');
    for (const x of ['Edit(//opt/asuna-nexus/**)', 'Bash(cd /opt/asuna-nexus*)', 'Bash(systemctl restart *)', 'Bash(git push *)', 'Bash(git -C *)', 'Bash(*publicar.sh*)', 'Bash(*asuna-firma*)', 'Read(//etc/asuna-nexus/**)', 'Read(//root/asuna-firma-taller/**)']) assert.ok(r.includes(x), x);
});
