import dns from 'node:dns/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import type { MensajeEntrante } from '../src/messages/engine.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';

import { banco } from './banco.ts';

// Aquí no hay internet: tampoco DNS (cada archivo de pruebas corre en su propio proceso).
dns.lookup = (async () => { throw new Error('sin red'); }) as unknown as typeof dns.lookup;
const log = crearLogger('silent');
const ANA = '573000000021@s.whatsapp.net', BETO = '573000000022@s.whatsapp.net';
const GRUPO = '120363000000000123@g.us';

test('banco sin límite: depositar todo aunque sea una cantidad gigante', async () => {
    const { nx, decir } = banco();
    nx.db.tocarUsuario(ANA, 'Ana');
    nx.db.sumarMonedas(ANA, 1e87);
    assert.match(await decir('#depositar todo'), /Depositaste \*\$1\.000\.000/);
    assert.equal(nx.db.usuario(ANA)!.monedas, 0);
    assert.match(await decir('#retirar todo'), /Retiraste/);
    assert.equal(nx.db.usuario(ANA)!.monedas, 1e87);
});

test('economía: trabajar, banco, transferir y tienda', async () => {
    const { nx, decir } = banco();
    assert.match(await decir('#work'), /ganaste \*\$/);
    assert.match(await decir('#work'), /Vuelve en/);
    nx.db.sumarMonedas(ANA, 100_000);
    const antes = nx.db.usuario(ANA)!.monedas;
    assert.match(await decir('#depositar 50000'), /Depositaste \*\$50\.000\*/);
    assert.equal(nx.db.usuario(ANA)!.monedas, antes - 50_000);
    assert.match(await decir('#retirar 20000'), /Retiraste/);
    assert.match(await decir('#retirar 999999999'), /Uso/);
    assert.match(await decir('#transferir @x 1000', ANA, { menciones: [BETO] }), /Le pasaste \*\$1\.000\*/);
    assert.equal(nx.db.usuario(BETO)!.monedas, 1_000);
    assert.match(await decir('#transferir @x 999999999', ANA, { menciones: [BETO] }), /No te alcanza/);
    await nx.apagar();
});

test('tienda: el escudo protege del #hackear y sale en el inventario', async () => {
    const { nx, decir } = banco();
    nx.db.tocarUsuario(ANA, ''); nx.db.sumarMonedas(ANA, 100_000);
    assert.match(await decir('#comprar escudo'), /Compraste 1× 🛡️/);
    assert.match(await decir('#hackear', BETO, { menciones: [ANA] }), /escudo activo/);
    assert.match(await decir('#inventario'), /Escudo activo/);
    await nx.apagar();
});

test('mercado: vender un objeto, otro lo compra y el vendedor cobra 95 %', async () => {
    const { nx, decir } = banco();
    nx.db.tocarUsuario(ANA, ''); nx.db.sumarMonedas(ANA, 100_000);
    nx.db.tocarUsuario(BETO, ''); nx.db.sumarMonedas(BETO, 100_000);
    await decir('#comprar pocion');
    assert.match(await decir('#mercado vender objeto pocion 10000'), /Publicado \*pocion\*/);
    assert.match(await decir('#mercado'), /1\. 🎒 \*pocion\*/);
    assert.match(await decir('#mercado comprar 1', BETO), /Recibo/);
    assert.equal(nx.db.usuario(ANA)!.monedas, 100_000 - 5_000 + 9_500);
    assert.equal(nx.db.usuario(BETO)!.monedas, 90_000);
    await nx.apagar();
});

test('casino: la apuesta se cobra, no deja apostar sin plata, blackjack termina', async () => {
    const { nx, decir } = banco();
    assert.match(await decir('#slot 1000'), /No te alcanza/);
    nx.db.tocarUsuario(ANA, ''); nx.db.sumarMonedas(ANA, 50_000);
    const r = await decir('#slot 1000');
    assert.match(r, /Ganaste|Perdiste/);
    const bj = await decir('#blackjack 1000');
    if (!/BLACKJACK/.test(bj)) {
        assert.match(bj, /#pedir/);
        assert.match(await decir('#plantarse'), /Ganaste|Perdiste|Empate/);
    }
    assert.match(await decir('#plantarse'), /No tienes partida/);
    assert.match(await decir('#piedra'), /vs/);
    await nx.apagar();
});

test('millonario: se responde SIN # y otro usuario no puede responder por ti', async () => {
    const { nx, decir } = banco();
    const q = await decir('#millonario');
    assert.match(q, /Pregunta 1\/10/);
    assert.equal(await decir('a', BETO), '', 'Beto no juega: se ignora');
    const r = await decir('retirarme');
    assert.match(r, /Te retiraste con \*\$0\*/);
    assert.equal(await decir('a'), '', 'ya no hay juego: un "a" normal no se responde');
    await nx.apagar();
});

test('actividad: se cuentan los mensajes del grupo (sin guardar el texto) para #mensajes', async () => {
    const dir = dirTemporal();
    const nx = new Nexus(configPrueba(dir), async () => new SocketFalso(), REGISTROS, log);
    const s = new SocketFalso();
    for (let i = 0; i < 5; i++) nx.mensajes.recibir('principal', s, { key: { id: 'ACT' + i, remoteJid: GRUPO, participant: BETO, fromMe: false }, message: { conversation: 'hola' }, messageTimestamp: Math.floor(Date.now() / 1000) });
    await nx.apagar(); // vuelca los contadores
    const n2 = new Nexus(configPrueba(dir), async () => new SocketFalso(), REGISTROS, log);
    assert.equal(n2.db.actividadDe(GRUPO, BETO)?.mensajes, 5);
    assert.equal(JSON.stringify(n2.db.datosDe('u')).includes('hola'), false);
    await n2.apagar();
});

test('interacciones: sin internet igual responden con texto; +18 bloqueado sin #18on', async (t) => {
    const fetchReal = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error('sin red'); }) as typeof fetch;
    t.after(() => { globalThis.fetch = fetchReal; });
    const { nx, decir } = banco();
    assert.match(await decir('#abrazar', ANA, { menciones: [BETO] }), /@573000000021 abrazó a @573000000022/);
    assert.match(await decir('#llorar', BETO), /está llorando/);
    assert.match(await decir('#follar', ANA, { menciones: [BETO] }), /\+18 apagados/);
    nx.db.guardarGrupo(GRUPO, { ajustes: { '18': true } });
    // Con #18on falta que la persona confirme ser mayor de edad
    assert.match(await decir('#chupar', BETO, { menciones: [ANA] }), /mayores de 18/);
    assert.match(await decir('#mayor18', BETO), /Confirmaste/);
    assert.match(await decir('#follar', BETO, { menciones: [ANA] }), /se folló a/);
    // El comando de admins lo apaga
    assert.match(await decir('#18off', 'admin@s.whatsapp.net'), /apagado/);
    assert.match(await decir('#anal', BETO, { menciones: [ANA] }), /\+18 apagados/);
    await nx.apagar();
});

test('waifus: aparece, el primero la reclama, se vende y se regala', async (t) => {
    const fetchReal = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error('sin red'); }) as typeof fetch;
    t.after(() => { globalThis.fetch = fetchReal; });
    const { nx, decir } = banco();
    assert.match(await decir('#reclamar'), /No hay ninguna/);
    assert.match(await decir('#neko'), /Apareció .*Neko/);
    assert.match(await decir('#reclamar', BETO), /se quedó con/);
    assert.match(await decir('#reclamar'), /No hay ninguna/);
    assert.match(await decir('#harem', BETO), /Harem de/);
    assert.match(await decir('#regalarwaifu 1', BETO, { menciones: [ANA] }), /le regaló/);
    assert.match(await decir('#vwaifu 1'), /Vendiste/);
    assert.ok(nx.db.usuario(ANA)!.monedas > 0);
    await nx.apagar();
});

test('pokémon: capturar, pokédex, entrenar hasta evolucionar, vender', async (t) => {
    const fetchReal = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error('sin red'); }) as typeof fetch;
    t.after(() => { globalThis.fetch = fetchReal; });
    const { nx, decir } = banco();
    const { crearPoke } = await import('../src/plugins/builtin/pokemon.ts');
    const { cambiarU, leerU } = await import('../src/plugins/lib/comun.ts');
    const r = await decir('#pokemon');
    assert.match(r, /Clic![\s\S]*Tienes \*1\* Pokémon|escapó/);
    cambiarU(nx.db, ANA, (u) => { u.pokemon = [crearPoke(4, 15)]; }); // Charmander Nv.15 → evoluciona en 16
    nx.db.tocarUsuario(ANA, ''); nx.db.sumarMonedas(ANA, 10_000);
    const e = await decir('#entrenar 1');
    assert.match(e, /evolucionó a \*Charmeleon\*/);
    assert.match(await decir('#pokedex'), /Charmeleon/);
    assert.match(await decir('#vender 1'), /Vendiste \*Charmeleon\*/);
    assert.equal(leerU(nx.db, ANA).pokemon.length, 0);
    await nx.apagar();
});

test('pokémon: intercambio solo con aceptación y duelo con apuesta paga al ganador', async (t) => {
    const fetchReal = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error('sin red'); }) as typeof fetch;
    t.after(() => { globalThis.fetch = fetchReal; });
    const { nx, decir } = banco();
    const { crearPoke } = await import('../src/plugins/builtin/pokemon.ts');
    const { cambiarU, leerU } = await import('../src/plugins/lib/comun.ts');
    cambiarU(nx.db, ANA, (u) => { u.pokemon = [crearPoke(25, 10)]; });
    cambiarU(nx.db, BETO, (u) => { u.pokemon = [crearPoke(1, 10)]; });
    assert.match(await decir('#intercambiar 1 1', ANA, { menciones: [BETO] }), /ofrece \*Pikachu\* por \*Bulbasaur\*/);
    assert.equal(leerU(nx.db, ANA).pokemon[0]!.n, 'Pikachu', 'nada cambia sin aceptar');
    assert.match(await decir('#intercambiar aceptar', BETO), /Hecho/);
    assert.equal(leerU(nx.db, ANA).pokemon[0]!.n, 'Bulbasaur');
    for (const j of [ANA, BETO]) { nx.db.tocarUsuario(j, ''); nx.db.sumarMonedas(j, 10_000); }
    await decir('#duelo 5000 1', ANA, { menciones: [BETO] });
    const fin = await decir('#aceptar 1', BETO);
    assert.match(fin, /Gana/);
    const total = nx.db.usuario(ANA)!.monedas + nx.db.usuario(BETO)!.monedas;
    assert.equal(total, 20_000, 'el dinero no se crea ni se pierde');
    await nx.apagar();
});

test('dbz: invocar, álbum, ficha y vender repetidos', async () => {
    const { nx, decir } = banco();
    assert.match(await decir('#invocar'), /Shenlong/);
    assert.match(await decir('#dbzalbum'), /Tu álbum DBZ/);
    assert.match(await decir('#dbzinfo vegeta'), /Príncipe|príncipe/);
    assert.match(await decir('#dbzvender repetidos'), /Uso|Vendiste \*0\*|Vendiste/);
    await nx.apagar();
});

test('juegos de grupo: trivia se gana respondiendo la letra; triqui contra el bot', async () => {
    const { nx, decir } = banco();
    const q = await decir('#trivia');
    const m = q.match(/\n([abcd])\) /g);
    assert.ok(m && m.length === 4);
    const { PREGUNTAS } = await import('../src/plugins/lib/preguntas.ts');
    const preg = PREGUNTAS.find((p) => q.includes(p.p))!;
    const letra = q.split('\n').find((l) => l.endsWith(') ' + preg.o[0]))![0]!;
    assert.match(await decir(letra, BETO), /acertó/);
    assert.ok(nx.db.usuario(BETO)!.monedas >= 3_000);
    assert.equal(await decir(letra, ANA), '', 'ya terminó');
    assert.match(await decir('#tresenraya'), /Tres en raya/);
    const r = await decir('5');
    assert.match(r, /❌/);
    await nx.apagar();
});

test('ajedrez: jugadas ilegales se rechazan y el mate del pastor termina la partida', async () => {
    const { nx, decir } = banco();
    await decir('#ajedrez', ANA, { menciones: [BETO] });
    assert.match(await decir('#mover e2e5'), /ilegal/);
    assert.match(await decir('#mover e7e5', BETO), /No es tu turno/);
    for (const [j, quien] of [['e2e4', ANA], ['e7e5', BETO], ['f1c4', ANA], ['b8c6', BETO], ['d1h5', ANA], ['g8f6', BETO]] as const) await decir('#mover ' + j, quien);
    assert.match(await decir('#mover h5f7'), /JAQUE MATE/);
    await nx.apagar();
});

test('mafia: los roles llegan por privado y #unirme sirve para la sala', async () => {
    const { nx, s, decir } = banco();
    const J = ['573000000031', '573000000032', '573000000033', '573000000034'].map((n) => n + '@s.whatsapp.net');
    assert.match(await decir('#mafia crear', J[0]), /Sala de Mafia/);
    for (const j of J.slice(1)) assert.match(await decir('#unirme', j), /entró a la mafia/);
    await decir('#iniciar', J[0]);
    const privados = s.enviados.filter((e) => e.jid.endsWith('@s.whatsapp.net') && /Eres/.test(String(e.contenido.text)));
    assert.equal(privados.length, 4);
    assert.equal(privados.filter((e) => /MAFIA/.test(String(e.contenido.text))).length, 1);
    await nx.apagar();
});

test('social: casarse necesita anillo y aceptación; secuestro borra los mensajes', async (t) => {
    const fetchReal = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error('sin red'); }) as typeof fetch;
    t.after(() => { globalThis.fetch = fetchReal; });
    const { nx, s, decir } = banco();
    assert.match(await decir('#casar', ANA, { menciones: [BETO] }), /Necesitas un anillo/);
    nx.db.tocarUsuario(ANA, ''); nx.db.sumarMonedas(ANA, 60_000);
    await decir('#comprar anillo');
    assert.match(await decir('#casar', ANA, { menciones: [BETO] }), /propone matrimonio/);
    assert.match(await decir('#acepto', BETO), /se casaron/);
    assert.match(await decir('#pareja', BETO), /Casado\/a con/);
    nx.db.tocarUsuario(BETO, ''); nx.db.sumarMonedas(BETO, 10_000);
    assert.match(await decir('#secuestrar 5000', BETO, { menciones: [ANA] }), /secuestró/);
    const antes = s.enviados.length;
    await decir('hola soy ana');
    assert.ok(s.enviados.slice(antes).some((e) => 'delete' in e.contenido), 'borró el mensaje de la secuestrada');
    await nx.apagar();
});
