import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import { PuertaAdmin } from '../src/admin/gateway.ts';
import { sha256, firmarToken, verificarToken } from '../src/admin/auth.ts';
import { SocketFalso, configPrueba, dirTemporal } from './falso.ts';

const log = crearLogger('silent');

async function levantar(t: { after(fn: () => Promise<void>): void }) {
    const cfg = configPrueba(dirTemporal());
    cfg.admin.claveHash = sha256('clave-de-prueba-123');
    const nx = new Nexus(cfg, async () => { const s = new SocketFalso(); setTimeout(() => s.pedirQr(), 5); return s; }, REGISTROS, log);
    const puerta = new PuertaAdmin(nx, cfg.admin, log);
    const puerto = await puerta.escuchar();
    const base = `http://127.0.0.1:${puerto}`;
    const pedir = async (ruta: string, o: { metodo?: string; token?: string; cuerpo?: unknown; cabeceras?: Record<string, string> } = {}) => {
        const r = await fetch(base + ruta, {
            method: o.metodo ?? 'GET',
            headers: { ...(o.cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(o.token ? { Authorization: 'Bearer ' + o.token } : {}), ...o.cabeceras },
            body: o.cuerpo !== undefined ? JSON.stringify(o.cuerpo) : undefined,
            signal: AbortSignal.timeout(5000),
        });
        const out = { estado: r.status, json: (await r.json()) as any }; return out;
    };
    t.after(async () => { await puerta.cerrar(); await nx.apagar(); });
    nx.iniciar();
    return { nx, pedir, base };
}

test('tokens: firma, vencimiento y revocación', () => {
    const { token } = firmarToken({ sub: 'owner', rol: 'owner' }, 's'.repeat(40), 5);
    assert.ok(verificarToken(token, 's'.repeat(40), 0));
    assert.equal(verificarToken(token, 'otro'.repeat(10), 0), null, 'otra firma');
    assert.equal(verificarToken(token + 'x', 's'.repeat(40), 0), null, 'alterado');
    assert.equal(verificarToken(token, 's'.repeat(40), Math.floor(Date.now() / 1000) + 10), null, 'revocado');
    const viejo = firmarToken({ sub: 'owner', rol: 'owner' }, 's'.repeat(40), -1);
    assert.equal(verificarToken(viejo.token, 's'.repeat(40), 0), null, 'vencido');
});

test('panel web /owner: se sirve con política de seguridad estricta y sin claves adentro', async (t) => {
    const { base } = await levantar(t);
    const r = await fetch(base + '/owner');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') ?? '', /text\/html/);
    assert.match(r.headers.get('content-security-policy') ?? '', /script-src 'self'/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.match(await r.text(), /\/owner\/app\.js/);
    const js = await fetch(base + '/owner/app.js');
    assert.equal(js.status, 200);
    const codigo = await js.text();
    assert.match(codigo, /\/v1\/sesion/);
    assert.doesNotMatch(codigo, /\.innerHTML\s*=|insertAdjacentHTML|outerHTML/, 'nunca innerHTML: los nombres de grupos los escribe cualquiera');
    assert.equal((await fetch(base + '/owner/otro.js')).status, 401, 'solo los 3 archivos del panel son públicos');
});

test('API: salud libre, el resto pide token; clave incorrecta da 401', async (t) => {
    const { pedir } = await levantar(t);
    assert.equal((await pedir('/v1/salud')).estado, 200);
    assert.equal((await pedir('/v1/resumen')).estado, 401);
    assert.equal((await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'mala' } })).estado, 401);
    const ok = await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } });
    assert.equal(ok.estado, 200);
    const r = await pedir('/v1/resumen', { token: ok.json.token });
    assert.equal(r.estado, 200);
    assert.equal(typeof r.json.recursos.rssMB, 'number');
    assert.equal((await pedir('/v1/noexiste', { token: ok.json.token })).estado, 404);
});

test('API: frena la fuerza bruta de claves', async (t) => {
    const { pedir } = await levantar(t);
    const estados: number[] = [];
    for (let i = 0; i < 7; i++) estados.push((await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'x' + i } })).estado);
    assert.deepEqual(estados.slice(0, 5), [401, 401, 401, 401, 401]);
    assert.equal(estados[5], 429);
});

test('API: sub-bots, sesiones paginadas, idempotencia, borrado con confirmación y auditoría', async (t) => {
    const { pedir } = await levantar(t);
    const token = (await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } })).json.token as string;
    const idem = { 'Idempotency-Key': 'abc-1' };
    const a = await pedir('/v1/subbots', { metodo: 'POST', token, cuerpo: { numero: '573000000020' }, cabeceras: idem });
    assert.equal(a.estado, 201);
    assert.equal(a.json.codigo, 'ABCD1234');
    const b = await pedir('/v1/subbots', { metodo: 'POST', token, cuerpo: { numero: '573000000020' }, cabeceras: idem });
    assert.deepEqual(b.json, a.json, 'repetido: misma respuesta, sin repetir la acción');
    assert.equal((await pedir('/v1/subbots', { metodo: 'POST', token, cuerpo: { numero: '12' } })).estado, 409);

    const lista = await pedir('/v1/sesiones?limite=1', { token });
    assert.equal(lista.json.items.length, 1);
    assert.ok(lista.json.siguiente, 'hay otra página');

    const id = a.json.sesionId as string;
    assert.equal((await pedir(`/v1/sesiones/${id}`, { metodo: 'DELETE', token })).estado, 428, 'sin confirmar no borra');
    assert.equal((await pedir(`/v1/sesiones/${id}`, { metodo: 'DELETE', token, cabeceras: { 'X-Confirmar': 'borrar' } })).estado, 200);
    assert.equal((await pedir('/v1/sesiones/principal', { metodo: 'DELETE', token, cabeceras: { 'X-Confirmar': 'borrar' } })).estado, 409);

    const aud = await pedir('/v1/auditoria', { token });
    const acciones = (aud.json as { accion: string }[]).map((x) => x.accion);
    assert.ok(acciones.includes('subbot.crear') && acciones.includes('sesion.borrar'));
});

test('API: perfiles de recursos, plugins y revocar todos los tokens', async (t) => {
    const { pedir } = await levantar(t);
    const token = (await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } })).json.token as string;
    assert.equal((await pedir('/v1/recursos', { metodo: 'PUT', token, cuerpo: { perfil: 'turbo' } })).estado, 400);
    const r = await pedir('/v1/recursos', { metodo: 'PUT', token, cuerpo: { perfil: 'ahorro' } });
    assert.equal(r.json.concurrencia, 4);
    assert.equal((await pedir('/v1/plugins/ping', { metodo: 'POST', token, cuerpo: { activo: false } })).estado, 200);
    const pl = await pedir('/v1/plugins', { token });
    assert.equal((pl.json as { id: string; activo: boolean }[]).find((p) => p.id === 'ping')!.activo, false);
    assert.equal((await pedir('/v1/sesion/revocar', { metodo: 'POST', token, cuerpo: {} })).estado, 200);
    assert.equal((await pedir('/v1/resumen', { token })).estado, 401, 'el token viejo ya no sirve');
});

test('API: cuerpo gigante o JSON roto no tumban nada', async (t) => {
    const { pedir } = await levantar(t);
    const token = (await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } })).json.token as string;
    assert.equal((await pedir('/v1/subbots', { metodo: 'POST', token, cuerpo: { numero: 'x'.repeat(40_000) } })).estado, 413);
    assert.equal((await pedir('/v1/salud')).estado, 200, 'sigue vivo');
});

test('API: vincular el número principal entrega el código', async (t) => {
    const { pedir } = await levantar(t);
    const token = (await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } })).json.token as string;
    const r = await pedir('/v1/sesiones/principal/vincular', { metodo: 'POST', token, cuerpo: { numero: '573000000030' } });
    assert.equal(r.estado, 200);
    assert.equal(r.json.codigo, 'ABCD1234');
    assert.equal((await pedir('/v1/sesiones/noexiste/vincular', { metodo: 'POST', token, cuerpo: { numero: '573000000030' } })).estado, 409);
});

test('API: dispositivo de la app — renovación rotada y revocación remota', async (t) => {
    const { pedir } = await levantar(t);
    const r = await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123', dispositivo: 'Celular de prueba' } });
    assert.ok(r.json.renovacion && r.json.dispositivo);
    const r2 = await pedir('/v1/sesion/renovar', { metodo: 'POST', cuerpo: { renovacion: r.json.renovacion } });
    assert.equal(r2.estado, 200);
    assert.notEqual(r2.json.renovacion, r.json.renovacion);
    assert.equal((await pedir('/v1/sesion/renovar', { metodo: 'POST', cuerpo: { renovacion: r.json.renovacion } })).estado, 401, 'el viejo ya no sirve');
    const token = r2.json.token as string;
    const lista = await pedir('/v1/dispositivos', { token });
    assert.equal(lista.json.length, 1);
    assert.equal((await pedir(`/v1/dispositivos/${r.json.dispositivo}`, { metodo: 'DELETE', token })).estado, 200);
    assert.equal((await pedir('/v1/sesion/renovar', { metodo: 'POST', cuerpo: { renovacion: r2.json.renovacion } })).estado, 401, 'revocado');
});

test('API: PATCH por cabecera (Android) y jid con @ codificado', async (t) => {
    const { nx, pedir } = await levantar(t);
    nx.db.tocarUsuario('573000000088@s.whatsapp.net', 'X');
    const token = (await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } })).json.token as string;
    const r = await pedir('/v1/usuarios/573000000088%40s.whatsapp.net', { metodo: 'POST', token, cuerpo: { activo: false }, cabeceras: { 'X-HTTP-Method-Override': 'PATCH' } });
    assert.equal(r.estado, 200);
    assert.equal(nx.db.usuario('573000000088@s.whatsapp.net')!.activo, 0);
});

test('API: dar y quitar dinero a un usuario o a un número nuevo', async (t) => {
    const { nx, pedir } = await levantar(t);
    nx.db.tocarUsuario('573000000077@s.whatsapp.net', 'Ana');
    const token = (await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } })).json.token as string;
    const dar = (destino: string, cantidad: unknown) => pedir(`/v1/usuarios/${encodeURIComponent(destino)}/dinero`, { metodo: 'POST', token, cuerpo: { cantidad } });
    assert.equal((await dar('573000000077@s.whatsapp.net', 5000)).json.monedas, 5000);
    assert.equal((await dar('573000000077@s.whatsapp.net', -2000)).json.monedas, 3000);
    { const r9 = await dar('573000000077@s.whatsapp.net', -9000); assert.equal(r9.estado, 400, 'no queda en negativo: ' + JSON.stringify(r9.json)); }
    const nuevo = await dar('+57 300 000 0066', 1000);
    assert.equal(nuevo.json.jid, '573000000066@s.whatsapp.net');
    assert.equal(nx.db.usuario('573000000066@s.whatsapp.net')!.monedas, 1000);
    assert.equal((await dar('573000000077@s.whatsapp.net', 'mucho')).estado, 400);
    // Infinito: llega al tope y no se pasa aunque se dé más
    // Cantidades gigantes (más de 80 cifras)
    const enorme = '100000001000022870' + '0'.repeat(70);
    { const re = await dar('573000000077@s.whatsapp.net', enorme); assert.equal(re.json.monedas, 3000 + Number(enorme), JSON.stringify(re.json)); }
    // Infinito: gastar no le quita nada; el Owner sí puede quitarlo (queda en 0)
    assert.equal((await dar('573000000077@s.whatsapp.net', 'max')).json.monedas, Number.MAX_VALUE);
    assert.equal(nx.db.sumarMonedas('573000000077@s.whatsapp.net', -5_000_000_000), Number.MAX_VALUE);
    assert.equal((await dar('573000000077@s.whatsapp.net', -1)).json.monedas, 0);
});

test('API: incidentes, grupos y copias', async (t) => {
    const { nx, pedir } = await levantar(t);
    const token = (await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } })).json.token;
    nx.db.tocarGrupo('120363000000000055@g.us');
    nx.db.incidente('aviso', 'presion', 'alta');
    const inc = await pedir('/v1/incidentes', { token });
    assert.equal(inc.json.items[0].tipo, 'presion');
    const g = await pedir('/v1/grupos', { token });
    assert.equal(g.json.items.length, 1);
    const jid = encodeURIComponent('120363000000000055@g.us');
    assert.equal((await pedir('/v1/grupos/' + jid, { metodo: 'POST', token, cuerpo: { activo: false }, cabeceras: { 'X-HTTP-Method-Override': 'PATCH' } })).estado, 200);
    assert.equal(nx.db.grupo('120363000000000055@g.us')!.activo, 0);
    assert.equal((await pedir('/v1/grupos/' + jid, { metodo: 'POST', token, cuerpo: { activo: 'no' }, cabeceras: { 'X-HTTP-Method-Override': 'PATCH' } })).estado, 400);
    const anti = (proteccion: unknown) => pedir('/v1/grupos/' + jid, { metodo: 'POST', token, cuerpo: { proteccion }, cabeceras: { 'X-HTTP-Method-Override': 'PATCH' } });
    assert.equal((await anti({ links: true, videos: true })).estado, 200);
    const p = (await pedir('/v1/grupos', { token })).json.items[0].proteccion;
    assert.deepEqual([p.links, p.videos, p.imagenes], [true, true, false]);
    for (const malo of [{ otra: true }, { links: 'si' }, {}, null]) assert.equal((await anti(malo)).estado, 400);
    const c = await pedir('/v1/copias', { metodo: 'POST', token });
    assert.equal(c.estado, 201);
    assert.equal((await pedir('/v1/copias', { token })).json.items.length, 1);
});

test('API: ajustes por secciones; la clave nunca vuelve; valores malos se rechazan', async (t) => {
    const { pedir } = await levantar(t);
    const token = (await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } })).json.token as string;
    const a = await pedir('/v1/ajustes', { token });
    assert.equal(a.estado, 200);
    const j = a.json as { secciones: string[]; ajustes: { id: string; valor: unknown; puesto?: boolean }[] };
    assert.ok(j.secciones.length >= 5);
    assert.equal(j.ajustes.find((x) => x.id === 'ia.activa')!.valor, true);
    assert.equal((await pedir('/v1/ajustes', { metodo: 'PATCH', token, cuerpo: { 'general.limite': 999 } })).estado, 400);
    assert.equal((await pedir('/v1/ajustes', { metodo: 'PATCH', token, cuerpo: { 'no.existe': 1 } })).estado, 400);
    const r = await pedir('/v1/ajustes', { metodo: 'PATCH', token, cuerpo: { 'ia.clave': 'sk-ant-secreta', 'ia.activa': false, 'general.prefijos': '#, !' } });
    assert.equal(r.estado, 200);
    const k = (r.json as typeof j).ajustes.find((x) => x.id === 'ia.clave')!;
    assert.equal(k.valor, '');
    assert.equal(k.puesto, true);
    assert.ok(!JSON.stringify(r.json).includes('sk-ant-secreta'), 'la clave no sale por la API');
    assert.equal((r.json as typeof j).ajustes.find((x) => x.id === 'general.prefijos')!.valor, '#,!');
});

test('API: configuración de cada bot y comandos prohibidos para todos los sub-bots', async (t) => {
    const { pedir } = await levantar(t);
    const token = (await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } })).json.token as string;
    const c = await pedir('/v1/sesiones/principal/config', { metodo: 'PATCH', token, cuerpo: { modo: 'grupos', nombre: 'Asuna' } });
    assert.equal(c.estado, 200);
    assert.equal(c.json.modo, 'grupos');
    assert.equal((await pedir('/v1/sesiones/principal/config', { metodo: 'PATCH', token, cuerpo: { prefijo: 'muy largo' } })).estado, 400);
    assert.equal((await pedir('/v1/sesiones/nada/config', { token })).estado, 404);
    const g = await pedir('/v1/subbots/comandos', { metodo: 'PUT', token, cuerpo: { comandosOff: ['ping'] } });
    assert.deepEqual(g.json.comandosOff, ['ping']);
    const pl = (await pedir('/v1/plugins', { token })).json as { lista?: { id: string; categoria: string }[] };
    assert.ok((pl.lista ?? (pl as unknown as { id: string; categoria: string }[])).some?.((p) => p.id === 'ping' && p.categoria === 'Herramientas'));
});

test('API: dar y quitar Owner; el principal no se toca, pide confirmación y queda en la auditoría', async (t) => {
    const { nx, pedir } = await levantar(t);
    const { token } = (await pedir('/v1/sesion', { metodo: 'POST', cuerpo: { clave: 'clave-de-prueba-123' } })).json;
    const poner = (d: string, metodo = 'PUT', conf = metodo === 'PUT' ? 'dar' : 'quitar', tk = token) => pedir('/v1/owners/' + encodeURIComponent(d), { metodo, token: tk, cabeceras: { 'X-Confirmar': conf } });
    assert.equal((await poner('573000000088', 'PUT', 'dar', '')).estado, 401, 'sin entrar no');
    assert.equal((await poner('573000000088', 'PUT', '')).estado, 428);
    assert.equal((await poner('123')).estado, 400);
    assert.equal((await poner('99999999999@lid')).estado, 404, 'un oculto que nunca escribió no');
    const r = await poner('573000000088');
    assert.deepEqual(r.json.items.map((o: any) => [o.numero, o.fijo]), [['573000000001', true], ['573000000088', false]]);
    assert.equal((await poner('573000000001', 'DELETE')).estado, 409);
    assert.equal((await poner('573000000088', 'DELETE')).json.items.length, 1);
    assert.equal((await poner('573000000088', 'DELETE')).estado, 404);
    assert.deepEqual(nx.db.ultimaAuditoria(10).map((a: any) => a.accion).filter((a: string) => a.startsWith('owner.')).sort(), ['owner.dar', 'owner.quitar']);
});

test('app de administrar: versión y APK públicos, el archivo coincide con su huella y nada más queda expuesto', async (t) => {
    const { base } = await levantar(t);
    const v = await (await fetch(base + '/app/version.json')).json() as { codigo: number; apk: string; sha256: string };
    assert.ok(v.apk.startsWith('https://asunabot.com/app/'), 'la app solo acepta descargas de su página');
    const r = await fetch(base + new URL(v.apk).pathname);
    assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.equal(createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex'), v.sha256);
    assert.equal((await fetch(base + '/app', { method: 'HEAD' })).status, 200);
    for (const mala of ['/app/..%2fpackage.json', '/app/firma/nexus.jks', '/app/otro.txt']) assert.notEqual((await fetch(base + mala)).status, 200, mala);
});

test('página de vincular: es pública y no abre nada más', async (t) => {
    const { base } = await levantar(t);
    for (const r of ['/', '/vincular']) {
        const p = await fetch(base + r); assert.equal(p.status, 200);
        assert.match(p.headers.get('content-security-policy') ?? '', /script-src 'self'/);
        assert.match(await p.text(), /\/vincular\.js/);
    }
    const js = await (await fetch(base + '/vincular.js')).text();
    assert.doesNotMatch(js, /\.innerHTML\s*=|insertAdjacentHTML|outerHTML/);
    for (const [r, tipo] of [['/vincular.css', /text\/css/], ['/vincular.jpg', /image\/jpeg/]] as const) assert.match((await fetch(base + r)).headers.get('content-type') ?? '', tipo);
    assert.equal((await fetch(base + '/vincular.html')).status, 401);
    assert.equal((await fetch(base + '/v1/resumen')).status, 401);
});
