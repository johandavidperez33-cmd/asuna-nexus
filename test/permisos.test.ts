import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Nexus } from '../src/nexus.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { crearLogger } from '../src/core/logger.ts';
import { SocketFalso, configPrueba, dirTemporal, esperar } from './falso.ts';
import type { Contexto } from '../src/plugins/runtime.ts';
import { decorar } from '../src/messages/estilo.ts';
import { numeroDeMenu } from '../src/plugins/menu-numeros.ts';

const log = crearLogger('silent');
let toma = true, oido = '';
/** Un juego de prueba que espera una respuesta. */
const JUEGO = { ficha: { ...REGISTROS[0]!.ficha, id: 'prueba.juego', nombres: ['juegoprueba'], permiso: 'todos' as const },
    cargar: async () => ({ ejecutar: async (c: Contexto) => { c.escuchar('juego', 60_000, async (r) => { oido = r.texto; if (toma) await r.responder('✅ Punto'); return toma; }); await c.responder('🎮 Va'); } }) };
const nuevo = (dir = dirTemporal()) => new Nexus(configPrueba(dir), async () => new SocketFalso(), [...REGISTROS, JUEGO], log);
const G = '120363000000000009@g.us', OWNER = '573000000001@s.whatsapp.net';
const ADMIN_LID = '700000000000001@lid', ADMIN_PN = '573000000081@s.whatsapp.net', VECINO = '700000000000002@lid';

/** Grupo como los de hoy: WhatsApp lista a la gente solo por su número oculto. */
class GrupoOculto extends SocketFalso {
    miembros: { id: string; admin?: string | null }[] = [{ id: ADMIN_LID, admin: 'admin' }, { id: VECINO }, { id: '700000000000009@lid', admin: 'admin' }];
    respuesta: { status: string }[] = [{ status: '200' }];
    lecturas = 0; falla = false;
    override user: { id: string; lid?: string } | undefined = { id: '573000000099:5@s.whatsapp.net', lid: '700000000000009:5@lid' };
    override async groupMetadata() { this.lecturas++; if (this.falla) throw new Error('rate-overlimit'); return { participants: this.miembros }; }
    override async groupParticipantsUpdate(jid: string, jids: string[], accion: string) { await super.groupParticipantsUpdate(jid, jids, accion); return this.respuesta; }
}
const montar = () => {
    const nx = nuevo(), s = new GrupoOculto();
    const decir = async (texto: string, de: string, o: { alt?: string; chat?: string; ctx?: Record<string, unknown>; propio?: boolean; ms?: number; sesion?: string } = {}) => {
        const antes = s.enviados.length, chat = o.chat ?? G;
        nx.mensajes.recibir(o.sesion ?? 'principal', s, {
            key: { id: 'P' + Math.random(), remoteJid: chat, ...(chat === G ? { participant: de, participantAlt: o.alt } : { remoteJidAlt: o.alt }), fromMe: !!o.propio },
            pushName: 'P', message: o.ctx ? { extendedTextMessage: { text: texto, contextInfo: o.ctx } } : { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000),
        });
        for (let i = 0; i < (o.ms ?? 1500) / 10 && s.enviados.length === antes; i++) await esperar(10);
        await esperar(15);
        return s.enviados.slice(antes).map((e) => String(e.contenido.text ?? e.contenido.caption ?? JSON.stringify(e.contenido))).join('\n');
    };
    return { nx, s, decir };
};
const con = (f: (m: ReturnType<typeof montar>) => Promise<void>) => async () => { const m = montar(); try { await f(m); } finally { await m.nx.apagar(); } };

test('admin reconocido aunque el mensaje traiga su número y el grupo solo muestre LID', con(async ({ decir }) => {
    assert.match(await decir('#cerrar', ADMIN_LID, { alt: ADMIN_PN }), /cerrado/);
    assert.match(await decir('#abrir', ADMIN_LID), /abierto/);
    assert.match(await decir('#cerrar', VECINO, { alt: '573000000082@s.whatsapp.net' }), /Solo los \*admins\*/);
}));

test('si WhatsApp no deja ver los admins se dice eso, no "solo admins"', con(async ({ s, decir }) => {
    s.falla = true;
    assert.match(await decir('#cerrar', ADMIN_LID), /no me dejó ver quiénes son/);
    s.falla = false;
    assert.match(await decir('#cerrar', ADMIN_LID), /cerrado/, 'se recupera solo');
}));

test('Owner con número oculto: se averigua al conectar, se guarda y sigue tras reiniciar', async () => {
    const dir = dirTemporal(), s = new GrupoOculto();
    let consultas = 0;
    Object.assign(s, { signalRepository: { lidMapping: { getLIDForPN: async (pn: string) => { consultas++; return pn === OWNER ? '700000000000077:3@lid' : null; } } } });
    const probar = async (nx: Nexus) => {
        const antes = s.enviados.length;
        nx.mensajes.recibir('principal', s, { key: { id: 'O' + Math.random(), remoteJid: G, participant: '700000000000077@lid', fromMe: false }, message: { conversation: '#subbots' }, messageTimestamp: Math.floor(Date.now() / 1000) });
        await esperar(150);
        return s.enviados.slice(antes).map((e) => String(e.contenido.text)).join();
    };
    let nx = nuevo(dir);
    try {
        assert.match(await probar(nx), /Solo el \*Owner\*/);
        await nx.mensajes.reconocerOwners(s); await nx.mensajes.reconocerOwners(s);
        assert.equal(consultas, 1, 'se pregunta una sola vez');
        assert.match(await probar(nx), /sub-bots/i);
    } finally { await nx.apagar(); }
    nx = nuevo(dir);
    try { assert.match(await probar(nx), /No hay sub-bots/); } finally { await nx.apagar(); }
});

test('mute, del y kick usan la identidad que muestra el grupo', con(async ({ s, decir }) => {
    const vecinoPn = '573000000082@s.whatsapp.net';
    await decir('hola', VECINO, { alt: vecinoPn, ms: 20 });
    await decir('#ping', VECINO, { alt: vecinoPn });
    assert.match(await decir('#mute 5', ADMIN_LID, { ctx: { participant: VECINO, stanzaId: 'X1', quotedMessage: { conversation: 'hola' } } }), /silenciado/);
    assert.match(await decir('sigo hablando', VECINO), /"delete"/);
    assert.match(await decir('sigo hablando', VECINO, { alt: vecinoPn }), /"delete"/);
    await decir('#unmute', ADMIN_LID, { ctx: { participant: VECINO, stanzaId: 'X1', quotedMessage: { conversation: 'hola' } } });
    assert.equal(await decir('ya puedo', VECINO, { ms: 40 }), '');
    assert.match(await decir('#del', ADMIN_LID, { ctx: { participant: VECINO, stanzaId: 'X1', quotedMessage: { conversation: 'hola' } } }), new RegExp(`"participant":"${VECINO}"`));
    assert.match(await decir('#del', ADMIN_LID, { ctx: { participant: '700000000000009@lid', stanzaId: 'X2', quotedMessage: { conversation: 'mío' } } }), /"fromMe":true/);
    await decir('#kick', ADMIN_LID, { ctx: { mentionedJid: [vecinoPn] } });
    assert.equal(s.grupo.at(-1), `remove:${VECINO}`);
}));

test('cuenta la verdad cuando WhatsApp rechaza o el bot no es admin', con(async ({ nx, s, decir }) => {
    s.respuesta = [{ status: '403' }];
    assert.match(await decir('#add 573000000055', ADMIN_LID), /privacidad/);
    s.respuesta = [{ status: '200' }];
    assert.match(await decir('#add 573000000055', ADMIN_LID), /Agregué/);
    s.miembros = s.miembros.slice(0, 2); nx.mensajes.olvidarAdmins(G);
    const antes = s.grupo.length;
    assert.match(await decir('#cerrar', ADMIN_LID), /necesito ser \*admin\*/);
    assert.equal(s.grupo.length, antes);
}));

test('menú: número suelto, con emoji, citando, desde el propio teléfono y sin gastar la espera', con(async ({ nx, decir }) => {
    assert.equal(await decir('4', VECINO, { ms: 40 }), '', 'sin menú no contesta números');
    const cita = { participant: '700000000000009@lid', stanzaId: 'M1', quotedMessage: { imageMessage: { caption: await decir('#menu', VECINO) } } };
    for (const t of ['4', '04', '4️⃣', '4.', ' 4 ']) assert.match(await decir(t, VECINO), /JUEGOS/, t);
    assert.match(await decir('13', '700000000000005@lid'), /No existe esa sección/, 'la sección Owner no se abre a otros');
    assert.match(await decir('13', '1@lid', { alt: OWNER }), /OWNER/);
    const otro = montar();
    try { assert.match(await otro.decir('3', VECINO, { ctx: cita }), /ECONOM/, 'citando el menú sirve aunque el bot se haya reiniciado'); } finally { await otro.nx.apagar(); }
    nx.db.crearSesion({ id: 'sb-yo', tipo: 'subbot', numero: '573000000099', dueno: OWNER });
    const chat = '573000000044@s.whatsapp.net';
    await decir('#menu', chat, { chat, propio: true, sesion: 'sb-yo' });
    assert.match(await decir('8', chat, { chat, propio: true, sesion: 'sb-yo' }), /STICKERS/);
}));

test('menú y juegos: el juego que espera un número va primero; si no era para él, abre el menú', con(async ({ decir }) => {
    await decir('#menu', VECINO);
    await decir('#juegoprueba', VECINO);
    toma = true;
    assert.match(await decir('4', VECINO), /Punto/);
    toma = false; oido = '';
    assert.match(await decir('4', VECINO), /JUEGOS/);
    assert.equal(oido, '4');
}));

test('Owner elegido en la app: manda al instante, también con número oculto, y deja de mandar al quitarlo o bloquearlo', con(async ({ nx, decir }) => {
    const pn = '573000000082@s.whatsapp.net', es = async (alt?: string) => !/Solo el \*Owner\*/.test(await decir('#subbots', VECINO, alt ? { alt } : {}));
    assert.equal(await es(), false);
    assert.equal(nx.ponerOwner(VECINO, true, 'p').ok, false, 'un oculto que nunca usó el bot no se puede elegir');
    await decir('#ping', VECINO);
    // Elegido por su LID (así sale en la lista quien escribe con número oculto)
    assert.ok(nx.ponerOwner(VECINO, true, 'p').ok);
    assert.equal(await es(), true);
    // Al conocerse su número, el permiso pasa a él y queda en un solo sitio
    nx.db.tocarUsuario(pn, 'V');
    assert.equal(await es(pn), true);
    assert.equal(await es(), true);
    assert.deepEqual(nx.listarOwners().filter((o) => !o.fijo).map((o) => o.jid), [pn]);
    nx.cambiarUsuario(pn, { activo: false }, 'p');
    assert.equal(await decir('#subbots', VECINO, { ms: 60 }), '', 'bloqueado: ni responde');
    assert.equal(nx.ponerOwner(pn, true, 'p').ok, false);
    nx.cambiarUsuario(pn, { activo: true }, 'p');
    assert.equal(await es(), true);
    assert.ok(nx.ponerOwner(pn, false, 'p').ok);
    assert.equal(await es(), false);
    // Elegir una fila vieja con LID cuando ya se conoce su número: vale para el número
    nx.db.tocarUsuario(VECINO, 'V');
    assert.ok(nx.ponerOwner(VECINO, true, 'p').ok);
    assert.equal(await es(), true);
}));

test('Owner elegido en un proceso: los otros procesos se enteran', async () => {
    const dir = dirTemporal(), a = nuevo(dir), b = nuevo(dir), s = new GrupoOculto();
    try {
        a.ponerOwner('573000000083', true, 'p');
        await b.revisarNodo();
        b.mensajes.recibir('principal', s, { key: { id: 'Z1', remoteJid: G, participant: '573000000083@s.whatsapp.net', fromMe: false }, message: { conversation: '#subbots' }, messageTimestamp: Math.floor(Date.now() / 1000) });
        await esperar(150);
        assert.match(String(s.enviados[0]?.contenido.text), /No hay sub-bots/);
    } finally { await a.apagar(); await b.apagar(); }
});

test('estilo: título, pie, y no toca lo que ya tiene marco', () => {
    assert.equal(decorar('🚪 Fuera: @1', 'Admins del grupo'), '✦ 『 🛡️ *Admins* 』\n> 🚪 Fuera: @1');
    assert.equal(decorar('🏆 *Top*\n\n1. Ana\n2. Leo', 'Perfil y economía', 'Asuna'), '✦ ━━ 『 🏆 *Top* 』 ━━ ✦\n\n1. Ana\n2. Leo\n\n> 🌹 _Asuna_');
    for (const t of ['✦ ━━ 『 x 』', '🗑️', '']) assert.equal(decorar(t, 'Owner'), t);
    assert.deepEqual(['0', '14', '99', 'hola 4', '4 gatos', '🔟', '12'].map(numeroDeMenu), ['', '', '', '', '', '10', '12']);
});
