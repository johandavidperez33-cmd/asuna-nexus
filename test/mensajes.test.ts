import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import type { MensajeEntrante } from '../src/messages/engine.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

const log = crearLogger('silent');
let n = 0;
function msg(texto: string, de = '573000000009@s.whatsapp.net', chat = '120363000000000001@g.us', id = 'M' + ++n): MensajeEntrante {
    return { key: { id, remoteJid: chat, participant: chat.endsWith('@g.us') ? de : undefined, fromMe: false }, pushName: 'Prueba', message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) };
}
function preparar() {
    const nexus = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), REGISTROS, log);
    return nexus;
}
const textos = (s: SocketFalso) => s.enviados.map((e) => e.contenido.text).filter(Boolean) as string[];
/** El código viaja dentro del mensaje con botón Copiar (o en el texto si el botón falla). */
const codigoBoton = (s: SocketFalso): string | undefined => {
    for (let i = s.enviados.length - 1; i >= 0; i--) {
        const inter = s.enviados[i]!.contenido.interactive as { nativeFlow?: { buttons?: { code?: string }[] } } | undefined;
        if (inter?.nativeFlow?.buttons?.[0]?.code) return inter.nativeFlow.buttons[0].code;
    }
    return undefined;
};

test('responde #ping, avisa si el comando no existe y calla con mensajes sin prefijo', async () => {
    const nx = preparar();
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('hola'));
    nx.mensajes.recibir('principal', s, msg('#noexiste'));
    nx.mensajes.recibir('principal', s, msg('#ping'));
    await esperar(30);
    const t = textos(s);
    assert.equal(t.length, 2, t.join(' | '));
    assert.equal(t.filter((x) => /Pong/.test(x)).length, 1);
    assert.equal(t.filter((x) => /\*#noexiste\* no existe/.test(x)).length, 1);
    await nx.apagar();
});

test('callar sub-bots donde está Asuna: el sub se calla en los grupos del principal, pero no en los suyos', async () => {
    const nx = preparar();
    nx.ajustes.cambiar({ 'general.retrasoMax': 0 });   // sin retardo "humano": responde al instante
    const G = '120363000000000001@g.us';   // grupo donde SÍ está el principal
    const H = '120363000000000099@g.us';   // grupo donde el principal NO está
    nx.db.crearSesion({ id: 'sb-1', tipo: 'subbot', numero: '573000000055', dueno: 'd@s.whatsapp.net' });
    nx.db.guardarDato('cliente', 'sb-1', { numero: '573000000055', dueno: 'd@s.whatsapp.net', fase: 'activa' });
    nx.db.guardarDato('gruposbot', 'principal', [{ jid: G }]);
    const s = new SocketFalso();
    let quien = 0;   // un número distinto cada vez: así el enfriamiento por usuario no interfiere
    const ping = (chat: string) => nx.mensajes.recibir('sb-1', s, msg('#ping', `5730000007${quien++}@s.whatsapp.net`, chat));
    // Apagado: el sub responde en el grupo del principal
    ping(G); await esperar(300);
    assert.match(textos(s).join('\n'), /Pong/, 'con el ajuste apagado el sub responde');
    // Encendido: se calla donde está el principal...
    nx.ajustes.cambiar({ 'subbots.calladoConPrincipal': true });
    const antes = s.enviados.length;
    ping(G); await esperar(300);
    assert.equal(s.enviados.length, antes, 'se calla en el grupo del principal');
    // ...pero sigue respondiendo en su propio grupo
    const textoAntes = textos(s).length;
    ping(H); await esperar(300);
    assert.match(textos(s).slice(textoAntes).join('\n'), /Pong/, 'en su propio grupo sigue respondiendo');
    await nx.apagar();
});

test('el mismo mensaje recibido por 2 bots del grupo se responde UNA vez', async () => {
    const nx = preparar();
    const a = new SocketFalso(), b = new SocketFalso();
    const m = msg('#ping');
    nx.mensajes.recibir('principal', a, m);
    nx.mensajes.recibir('sb-1', b, m);
    await esperar(30);
    assert.equal(textos(a).length + textos(b).length, 1);
    assert.equal(nx.mensajes.estadisticas.duplicados, 1);
    await nx.apagar();
});

test('comando de Owner: un usuario normal no puede, el Owner sí', async () => {
    const nx = preparar();
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('#estado'));
    nx.mensajes.recibir('principal', s, msg('#estado', '573000000001@s.whatsapp.net'));
    await esperar(30);
    const t = textos(s);
    assert.match(t[0]!, /Solo el \*Owner\*/);
    assert.match(t[1]!, /Estado de Asuna Nexus/);
    assert.doesNotMatch(t.join(' '), /undefined|NaN|\[object Object\]/);
    await nx.apagar();
});

test('límite por usuario y espera entre usos', async () => {
    const nx = preparar();
    const s = new SocketFalso();
    for (let i = 0; i < 3; i++) nx.mensajes.recibir('principal', s, msg('#ping'));
    await esperar(30);
    const t = textos(s);
    assert.equal(t.filter((x) => /Pong/.test(x)).length, 1, 'solo un Pong');
    assert.equal(t.filter((x) => /Espera \*\d+ s\*/.test(x)).length, 2);
    for (let i = 0; i < 20; i++) nx.mensajes.recibir('principal', s, msg('#menu', '573000000010@s.whatsapp.net'));
    await esperar(30);
    assert.ok(nx.mensajes.estadisticas.limitados > 0, 'el spam se limita');
    await nx.apagar();
});

test('economía: daily una vez al día y el saldo nunca es raro', async () => {
    const nx = preparar();
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('#daily', '573000000011@s.whatsapp.net', '573000000011@s.whatsapp.net'));
    await esperar(20);
    nx.mensajes.recibir('principal', s, msg('#daily', '573000000011@s.whatsapp.net', '573000000011@s.whatsapp.net'));
    await esperar(20);
    nx.mensajes.recibir('principal', s, msg('#balance', '573000000011@s.whatsapp.net', '573000000011@s.whatsapp.net'));
    await esperar(20);
    const t = textos(s);
    assert.match(t[0]!, /Reclamaste \*\$30\.000\*/);
    assert.match(t[1]!, /Ya reclamaste/);
    assert.match(t[2]!, /\$30\.000/);
    await nx.apagar();
});

test('#code crea el sub-bot y entrega el código de vinculación', async () => {
    const sockets: SocketFalso[] = [];
    const nx = new Nexus(configPrueba(dirTemporal()), async () => {
        const s = new SocketFalso(); sockets.push(s); setTimeout(() => s.pedirQr(), 5); return s;
    }, REGISTROS, log);
    const s = new SocketFalso();
    nx.db.guardarGrupo('120363000000000001@g.us',{ajustes:{code:true}});
    nx.mensajes.recibir('principal', s, msg('#code', '573000000012@s.whatsapp.net'));
    await esperar(80);
    for (const e of s.enviados) {
        if (JSON.stringify(e.contenido).includes('ABCD1234')) assert.equal(e.jid,'120363000000000001@g.us');
    }
    const inter = s.enviados.find((e) => e.contenido.interactive)?.contenido.interactive as { body: string; nativeFlow: { buttons: { type: string; code: string }[] } };
    assert.ok(inter.body.includes('ABCD1234'), 'el código va dentro del mismo mensaje, fácil de copiar');
    assert.deepEqual(inter.nativeFlow.buttons[0], { type: 'cta_copy', text: '📋 Copiar código', code: 'ABCD1234' });
    assert.equal(textos(s).filter((x) => x.includes('ABCD1234')).length, 0, 'un solo mensaje: no se repite el código');
    const lista = nx.listarSesiones({}) as { items: { tipo: string; numero: string }[] };
    assert.equal(lista.items.filter((x) => x.tipo === 'subbot').length, 1);
    assert.equal(lista.items[0]!.numero.includes('573000000012'), false, 'el número sale tapado');
    await nx.apagar();
});

test('un plugin que explota no tumba el motor y responde amable', async () => {
    const nx = new Nexus(configPrueba(dirTemporal()), async () => new SocketFalso(), [
        ...REGISTROS,
        { ficha: { id: 'roto', version: '0.0.1', nombres: ['roto'], descripcion: 'x', uso: 'roto', categoria: 'x', permiso: 'todos', timeoutMs: 1000, prioridad: 2 },
          cargar: async () => ({ ejecutar: async () => { throw new Error('boom'); } }) },
    ], log);
    const s = new SocketFalso();
    for (let i = 0; i < 5; i++) nx.mensajes.recibir('principal', s, msg('#roto', `5730000001${i}0@s.whatsapp.net`));
    await esperar(50);
    nx.mensajes.recibir('principal', s, msg('#roto', '573000000199@s.whatsapp.net'));
    await esperar(20);
    const t = textos(s);
    assert.match(t[0]!, /Algo falló/);
    assert.match(t.at(-1)!, /en revisión por fallos/, 'tras 5 fallos queda en cuarentena');
    nx.mensajes.recibir('principal', s, msg('#ping'));
    await esperar(20);
    assert.match(textos(s).at(-1)!, /Pong/, 'los demás comandos siguen funcionando');
    await nx.apagar();
});

test('#code solo en grupos elegidos: fuera de ellos no da código', async () => {
    const nx = new Nexus(configPrueba(dirTemporal()), async () => { const s = new SocketFalso(); setTimeout(() => s.pedirQr(), 5); return s; }, REGISTROS, log);
    nx.ajustes.cambiar({ 'subbots.soloGrupos': true });
    const s = new SocketFalso();
    nx.mensajes.recibir('principal', s, msg('#code', '573000000013@s.whatsapp.net'));
    await esperar(80);
    assert.match(textos(s).join('\n'), /no se pueden crear sub-bots/);
    await nx.apagar();
});

test('si falla el botón, #serbot entrega el texto en el mismo grupo autorizado',async()=>{
    const nx=new Nexus(configPrueba(dirTemporal()),async()=>{
        const s=new SocketFalso();setTimeout(()=>s.pedirQr(),5);return s;
    },REGISTROS,log);
    const sock=new SocketFalso();
    const enviar=sock.sendMessage.bind(sock);
    const grupo='120363000000000001@g.us';
    nx.db.guardarGrupo(grupo,{ajustes:{code:true}});
    nx.ajustes.cambiar({'subbots.soloGrupos':true});
    sock.sendMessage=async(jid,contenido)=>{
        if(contenido.interactive) throw Error('Sin botón');
        return enviar(jid,contenido);
    };
    nx.mensajes.recibir('principal',sock,msg('#serbot'));
    await esperar(300);
    assert.ok(sock.enviados.every(e=>e.jid===grupo));
    assert.match(textos(sock).join(' '),/ABCD1234/);
    assert.match(textos(sock).join(' '),/Dispositivos vinculados/);
    await nx.apagar();
});

test('subbot pendiente permanece bloqueado después de reiniciar y principal sigue funcionando',async()=>{
    const dir=dirTemporal(), cfg=configPrueba(dir);
    const crear=()=>new Nexus(cfg,async()=>new SocketFalso(),REGISTROS,log);
    let nx=crear();
    const sesion={id:'sb-test',tipo:'subbot' as const,numero:'573000000014',dueno:'titular'};
    nx.db.crearSesion(sesion);
    nx.db.guardarDato('cliente',sesion.id,{...sesion,fase:'pendiente'});
    await nx.apagar();
    nx=crear();
    const sub=new SocketFalso(),principal=new SocketFalso();
    nx.mensajes.recibir(sesion.id,sub,msg('#ping'));
    nx.mensajes.recibir('principal',principal,msg('#ping'));
    await esperar(100);
    assert.equal(sub.enviados.length,0);
    assert.ok(principal.enviados.length);
    await nx.apagar();
});

test('#code permite corregir el grupo y reintentar tras fallo, pero limita códigos emitidos', async () => {
    const nx = preparar();
    const s = new SocketFalso();
    let intentos = 0;
    nx.crearSubbot = async () => {
        if (++intentos === 1) throw Object.assign(new Error('interno'), { codigo: 'sin_socket' });
        return { codigo: 'ABCD1234', sesionId: 'prueba' };
    };
    const pedir = async () => {
        nx.mensajes.recibir('principal', s, msg('#code', '573000000012@s.whatsapp.net'));
        await esperar(80);
    };
    try {
        await pedir();
        assert.match(textos(s).at(-1)!, /no se pueden crear/);
        nx.db.guardarGrupo('120363000000000001@g.us', { ajustes: { code: true } });
        await pedir();
        assert.match(textos(s).at(-1)!, /conexión sigue pendiente/);
        await pedir();
        assert.equal(codigoBoton(s), 'ABCD1234');
        await pedir();
        assert.match(textos(s).at(-1)!, /Espera/);
        assert.equal(intentos, 2);
    } finally { await nx.apagar(); }
});

test('#code reemplaza la conexión fallida al volver a pedir el código', async () => {
    let conexiones = 0;
    const nx = new Nexus(configPrueba(dirTemporal()), async () => {
        const socket = new SocketFalso();
        if (++conexiones === 1) socket.requestPairingCode = async () => { throw Error('socket cerrado'); };
        setTimeout(() => socket.pedirQr(), 5);
        return socket;
    }, REGISTROS, log);
    const chat = new SocketFalso();
    nx.db.guardarGrupo('120363000000000001@g.us', { ajustes: { code: true } });
    try {
        for (let i = 0; i < 2; i++) {
            nx.mensajes.recibir('principal', chat, msg('#code'));
            await esperar(100);
        }
        assert.equal(conexiones, 2);
        assert.equal(codigoBoton(chat), 'ABCD1234');
    } finally { await nx.apagar(); }
});

test('#code espera la conexión lenta más allá de 20 s y deja margen para entregar', async (t) => {
    const socket = new SocketFalso();
    const nx = new Nexus(configPrueba(dirTemporal()), async () => socket, REGISTROS, log);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const resultado = nx.crearSubbot('573000000012', '573000000012@s.whatsapp.net');
        await new Promise<void>(resolve => setImmediate(resolve));
        t.mock.timers.tick(25_000);
        socket.pedirQr();
        assert.equal((await resultado).codigo, 'ABCD1234');
        assert.ok(REGISTROS.find(r => r.ficha.id === 'subbot.code')!.ficha.timeoutMs > 75_000);
    } finally { t.mock.timers.reset(); await nx.apagar(); }
});

test('#code distingue una sesión abierta y un cierre definitivo de una espera agotada', async () => {
    for (const codigo of [0, 403, 440, 401, 500]) {
        const socket = new SocketFalso();
        const nx = new Nexus(configPrueba(dirTemporal()), async () => socket, REGISTROS, log);
        try {
            const resultado = nx.sesiones.crearSubbot('573000000012', '573000000012@s.whatsapp.net', 100);
            await new Promise<void>(resolve => setImmediate(resolve));
            if (codigo === 403 || codigo === 440) socket.pedirQr();
            if (codigo) socket.cerrar(codigo);
            else socket.abrir();
            await assert.rejects(resultado, { codigo: codigo ? 'no_disponible' : 'ya_vinculado' });
        } finally { await nx.apagar(); }
    }
});

test('#code conserva la solicitud durante una reconexión y utiliza el socket nuevo', async () => {
    const sockets: SocketFalso[] = [];
    const nx = new Nexus(configPrueba(dirTemporal()), async () => {
        const socket = new SocketFalso();
        sockets.push(socket);
        setTimeout(() => sockets.length === 1 ? socket.cerrar(515) : socket.pedirQr(), 5);
        return socket;
    }, REGISTROS, log);
    try {
        const resultado = await nx.sesiones.crearSubbot('573000000012', '573000000012@s.whatsapp.net', 1000);
        assert.equal(resultado.codigo, 'ABCD1234');
        assert.equal(sockets.length, 2);
        assert.equal(sockets[0]!.terminado, true);
    } finally { await nx.apagar(); }
});

test('anti privado: advierte y a la 3.ª bloquea a quien manda comandos por privado; el Owner pasa', async () => {
    const nx = preparar();
    nx.ajustes.cambiar({ 'general.antiPriv': true });
    const s = new SocketFalso();
    const X = '573000000077@s.whatsapp.net';
    const pm = async (de = X) => { const a = s.enviados.length; nx.mensajes.recibir('principal', s, msg('#ping', de, de)); await esperar(60); return s.enviados.slice(a).map((e) => String(e.contenido.text ?? '')).join('\n'); };
    assert.match(await pm(), /1\/3/);
    assert.doesNotMatch(s.enviados.map((e) => String(e.contenido.text ?? '')).join('\n'), /Pong/, 'no corre el comando');
    assert.match(await pm(), /2\/3/);
    assert.match(await pm(), /bloquead/i);
    assert.equal(nx.db.usuario(X)?.activo, 0, 'queda bloqueado');
    const antes = s.enviados.length;
    await pm();
    assert.equal(s.enviados.length, antes, 'ya bloqueado: no responde más');
    // El Owner por privado sí puede usar comandos
    assert.match(await pm('573000000001@s.whatsapp.net'), /Pong/, 'el Owner pasa');
    await nx.apagar();
});
