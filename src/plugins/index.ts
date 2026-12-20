// Lista de plugins. Aquí solo va la FICHA de cada uno; su código se carga la primera vez que se usa.
// Para agregar un comando: crea builtin/<nombre>.ts con `export async function ejecutar(ctx)` y agrega su ficha aquí.

import type { Registro, ModuloPlugin, Permiso } from './runtime.ts';
import type { Prioridad } from '../core/scheduler.ts';

type Fila = [id: string, nombres: string[], descripcion: string, uso: string, extra?: { espera?: number; permiso?: Permiso; grupo?: boolean; ms?: number; prio?: Prioridad }];

/** Fichas compactas para paquetes grandes de comandos (un mismo archivo atiende varios). */
function paquete(categoria: string, cargar: () => Promise<ModuloPlugin>, filas: Fila[]): Registro[] {
    return filas.map(([id, nombres, descripcion, uso, x = {}]) => ({
        ficha: { id, version: '1.0.0', nombres, descripcion, uso, categoria, permiso: x.permiso ?? 'todos', soloGrupo: x.grupo, timeoutMs: x.ms ?? 10_000, prioridad: x.prio ?? 2, enfriamientoMs: x.espera },
        cargar,
    }));
}

/** Los id de plugin solo llevan a-z, 0-9, punto y guion. */
const idSeguro = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n').replace(/[^a-z0-9.-]/g, '');

const economia = () => import('./builtin/economia.ts');
const casino = () => import('./builtin/casino.ts');
const interacciones = () => import('./builtin/interacciones.ts');
const waifus = () => import('./builtin/waifus.ts');
const pokemon = () => import('./builtin/pokemon.ts');
const dbz = () => import('./builtin/dbz.ts');
const juegos = () => import('./builtin/juegos.ts');
const mafia = () => import('./builtin/mafia.ts');
const ajedrez = () => import('./builtin/ajedrez.ts');
const comunidad = () => import('./builtin/comunidad.ts');
const social = () => import('./builtin/social.ts');
import { SFW, NSFW } from './lib/gifs.ts';

export const REGISTROS: Registro[] = [
    {
        ficha: { id: 'ping', version: '1.0.0', nombres: ['ping'], descripcion: 'Mide cuánto tarda el bot en responder.', uso: 'ping', categoria: 'Utilidades', permiso: 'todos', timeoutMs: 5_000, prioridad: 2, enfriamientoMs: 3_000 },
        cargar: () => import('./builtin/ping.ts'),
    },
    {
        ficha: { id: 'menu', version: '1.0.0', nombres: ['menu', 'menú', 'help', 'ayuda'], descripcion: 'Muestra los comandos.', uso: 'menu', categoria: 'Utilidades', permiso: 'todos', timeoutMs: 5_000, prioridad: 2, enfriamientoMs: 5_000 },
        cargar: () => import('./builtin/menu.ts'),
    },
    {
        ficha: { id: 'subbot.code', version: '1.0.0', nombres: ['code', 'subbot', 'serbot'], descripcion: 'Vincula tu número como sub-bot (te da un código).', uso: 'code', categoria: 'Sub-bots', permiso: 'todos', timeoutMs: 30_000, prioridad: 2, enfriamientoMs: 120_000 },
        cargar: () => import('./builtin/subbot.ts'),
    },
    {
        ficha: { id: 'sistema.estado', version: '1.0.0', nombres: ['estado', 'status'], descripcion: 'Estado del servidor: memoria, sesiones y colas.', uso: 'estado', categoria: 'Owner', permiso: 'owner', timeoutMs: 5_000, prioridad: 2 },
        cargar: () => import('./builtin/estado.ts'),
    },
    {
        ficha: { id: 'media.sticker', version: '1.0.0', nombres: ['s', 'sticker', 'stiker'], descripcion: 'Convierte una imagen, GIF o video corto en sticker.', uso: 's (con foto o respondiendo a una)', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 90_000, prioridad: 3, enfriamientoMs: 5_000 },
        cargar: () => import('./builtin/media.ts'),
    },
    {
        ficha: { id: 'media.toimg', version: '1.0.0', nombres: ['toimg', 'img'], descripcion: 'Convierte un sticker en imagen.', uso: 'toimg (respondiendo a un sticker)', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 40_000, prioridad: 3, enfriamientoMs: 5_000 },
        cargar: () => import('./builtin/media.ts'),
    },
    {
        ficha: { id: 'media.mp3', version: '1.0.0', nombres: ['mp3', 'toaudio'], descripcion: 'Saca el audio de un video en MP3.', uso: 'mp3 (respondiendo a un video)', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 150_000, prioridad: 3, enfriamientoMs: 10_000 },
        cargar: () => import('./builtin/media.ts'),
    },
    {
        ficha: { id: 'media.play', version: '1.0.0', nombres: ['play', 'musica', 'música'], descripcion: 'Busca una canción en YouTube y la manda en audio.', uso: 'play [canción o link]', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 200_000, prioridad: 3, enfriamientoMs: 20_000 },
        cargar: () => import('./builtin/descargas.ts'),
    },
    {
        ficha: { id: 'media.video', version: '1.0.0', nombres: ['video', 'ytmp4'], descripcion: 'Busca un video en YouTube y lo manda (máx. 480p).', uso: 'video [nombre o link]', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 200_000, prioridad: 3, enfriamientoMs: 30_000 },
        cargar: () => import('./builtin/descargas.ts'),
    },
    ...paquete('Perfil y economía', economia, [
        ['economia.balance', ['balance', 'bal', 'saldo'], 'Tu saldo de monedas y banco.', 'balance [@usuario]'],
        ['economia.daily', ['daily', 'diario'], 'Reclama ¥30.000 cada 24 h (más con racha 🔥).', 'daily'],
        ['economia.setperfil', ['setperfil'], 'Crea tu perfil paso a paso (o cambia un dato).', 'setperfil [campo valor]'],
        ['economia.perfil', ['perfil'], 'Monedas, colecciones, nivel y estadísticas.', 'perfil [@usuario]'],
        ['economia.top', ['top'], 'Los 10 más ricos del grupo (o en tabla).', 'top [tabla]', { espera: 5_000 }],
        ['economia.mensajes', ['mensajes'], 'Quién escribe más en el grupo.', 'mensajes [@usuario]', { grupo: true }],
        ['economia.inactivos', ['inactivos'], 'Los miembros más inactivos.', 'inactivos [días]', { grupo: true, permiso: 'admin' }],
        ['economia.work', ['w', 'work', 'trabajar'], 'Trabaja y gana monedas (cada 1 min).', 'work'],
        ['economia.pesca', ['pesca', 'pescar'], 'Pesca y vende lo que saques (cada 1 min).', 'pesca'],
        ['economia.minar', ['minar'], 'Mina y vende minerales (cada 1 min).', 'minar'],
        ['economia.cazar', ['cazar'], 'Caza monstruos (cada 5 min).', 'cazar'],
        ['economia.cosechar', ['cosechar'], 'Cosecha y vende (cada 5 min).', 'cosechar'],
        ['economia.aventura', ['aventura'], 'Sal de aventura (cada 10 min).', 'aventura'],
        ['economia.mendigar', ['mendigar'], 'Pide unas monedas (cada 2 min).', 'mendigar'],
        ['economia.cofre', ['cofre'], 'Cofre gratis cada día.', 'cofre'],
        ['economia.semanal', ['semanal'], 'Recompensa grande cada 7 días.', 'semanal'],
        ['economia.mensual', ['mensual'], 'Recompensa enorme cada mes.', 'mensual'],
        ['economia.recompensas', ['recompensas'], 'Cuánto falta para cada recompensa.', 'recompensas'],
        ['economia.crime', ['crime', 'crimen'], 'Arriesga para ganar mucho o pagar multa (cada 2 min).', 'crime'],
        ['economia.hackear', ['hackear', 'robar'], 'Intenta robarle monedas a alguien (cada 5 min).', 'hackear @usuario'],
        ['economia.banco', ['banco'], 'Tu banco: gana 2 % al día y no te lo roban.', 'banco'],
        ['economia.depositar', ['depositar', 'dep'], 'Guarda monedas en el banco.', 'depositar [cantidad|todo]'],
        ['economia.retirar', ['retirar'], 'Saca monedas del banco.', 'retirar [cantidad|todo]'],
        ['economia.tienda', ['tienda'], 'Objetos: escudo, trébol, anillo, poción…', 'tienda'],
        ['economia.comprar', ['comprar'], 'Compra un objeto de la tienda.', 'comprar [objeto] [cantidad]'],
        ['economia.inventario', ['inventario', 'inv'], 'Tus objetos y acciones.', 'inventario'],
        ['economia.mercado', ['mercado'], 'Compra y vende Pokémon, waifus, guerreros y objetos.', 'mercado [vender|comprar N]'],
        ['economia.bolsa', ['bolsa'], 'Acciones que suben y bajan cada hora.', 'bolsa [comprar|vender] [código] [cant.]'],
        ['economia.transferir', ['transferir', 'dar'], 'Pásale monedas a alguien.', 'transferir @usuario [cantidad]'],
        ['economia.atrapar', ['atrapar'], 'Atrapa la lluvia de monedas del grupo.', 'atrapar', { grupo: true }],
        ['economia.misiones', ['misiones'], '3 retos diarios con premio.', 'misiones'],
        ['economia.mascota', ['mascota'], 'Mascota virtual: cuídala o se escapa.', 'mascota [adoptar|alimentar|jugar|bañar]'],
        ['economia.temporada', ['temporada'], 'Los 3 más activos de la semana ganan premio el lunes.', 'temporada', { grupo: true }],
        ['economia.canjear', ['canjear'], 'Canjea un código que regala dinero.', 'canjear [código]'],
        ['economia.negocio', ['negocio', 'negocios'], 'Negocios que dan dinero cada hora.', 'negocio [comprar N|cobrar]'],
        ['economia.rangos', ['rangos'], 'Rangos que salen en tu perfil.', 'rangos'],
        ['economia.comprarrango', ['comprarrango'], 'Compra un rango.', 'comprarrango N'],
        ['economia.wrapped', ['wrapped'], 'Resumen de todo lo que has hecho.', 'wrapped'],
    ]),
    ...paquete('Minijuegos de dinero', casino, [
        ['casino.blackjack', ['blackjack', 'bj'], 'Blackjack contra el bot.', 'blackjack [apuesta]'],
        ['casino.pedir', ['pedir'], 'Pide carta en tu blackjack.', 'pedir'],
        ['casino.plantarse', ['plantarse'], 'Te plantas en tu blackjack.', 'plantarse'],
        ['casino.poker', ['poker', 'póker'], 'Tu mano de 5 cartas contra la del bot.', 'poker [apuesta]'],
        ['casino.slot', ['slot', 'slots'], 'Tragamonedas (3 iguales paga x6, 💎 x10).', 'slot [apuesta]'],
        ['casino.coinflip', ['coinflip', 'cf'], 'Cara o sello: si aciertas, doblas.', 'coinflip [cara/sello] [apuesta]'],
        ['casino.loteria', ['loteria', 'lotería'], 'Boleto ¥1.000, premio ¥15.000.', 'loteria [1-20]'],
        ['casino.apostar', ['apostar'], 'Ruleta en vivo para el grupo.', 'apostar [rojo/negro/par/impar/0-36] [cant.]'],
        ['casino.girar', ['girar'], 'Gira la ruleta del grupo.', 'girar'],
        ['casino.millonario', ['millonario'], '¿Quién quiere ser millonario? 10 preguntas, hasta ¥50.000.', 'millonario', { espera: 30_000 }],
        ['casino.ruletarusa', ['ruletarusa'], '1 bala en 6: sobrevive y gana el 20 %.', 'ruletarusa [apuesta]'],
        ['casino.avion', ['avion', 'avión'], 'El multiplicador sube: bájate antes de que caiga.', 'avion [apuesta]'],
        ['casino.bajar', ['bajar'], 'Te bajas del avión.', 'bajar'],
    ]),
    ...paquete('Piedra, papel o tijera', casino, [
        ['ppt.piedra', ['piedra'], 'Juegas piedra contra el bot.', 'piedra', { espera: 3_000 }],
        ['ppt.papel', ['papel'], 'Juegas papel contra el bot.', 'papel', { espera: 3_000 }],
        ['ppt.tijera', ['tijera'], 'Juegas tijera contra el bot.', 'tijera', { espera: 3_000 }],
    ]),
    ...paquete('Interacciones con GIF', interacciones, [
        ...SFW.map(([c, , , solo]): Fila => [`gif.${idSeguro(c)}`, [c], solo.replace('{a} ', '').replace(/^./, (x) => x.toUpperCase()), `${c} [@usuario]`, { espera: 3_000, ms: 30_000 }]),
        ...NSFW.map(([c]): Fila => [`gif18.${idSeguro(c)}`, [c], '🔞 Solo con #18on activo.', `${c} [@usuario]`, { espera: 3_000, ms: 30_000, grupo: true }]),
    ]),
    ...paquete('Waifus y nekos', waifus, [
        ['waifu.waifu', ['waifu'], 'Aparece una waifu con su valor.', 'waifu', { ms: 30_000 }],
        ['waifu.neko', ['neko'], 'Aparece una neko.', 'neko', { ms: 30_000 }],
        ['waifu.husbando', ['husbando'], 'Aparece un husbando.', 'husbando', { ms: 30_000 }],
        ['waifu.kitsune', ['kitsune'], 'Aparece una kitsune.', 'kitsune', { ms: 30_000 }],
        ['waifu.reclamar', ['reclamar', 'claim'], 'Quédatela (2 min para reclamar, cada 3 min).', 'reclamar'],
        ['waifu.harem', ['harem'], 'Tu colección.', 'harem [@usuario] [página]'],
        ['waifu.verwaifu', ['verwaifu'], 'Ver otra vez una de tu harem.', 'verwaifu [nº]', { ms: 30_000 }],
        ['waifu.vwaifu', ['vwaifu'], 'Véndelas por monedas.', 'vwaifu [nº|todo]'],
        ['waifu.regalarwaifu', ['regalarwaifu'], 'Regálale una waifu a alguien.', 'regalarwaifu @persona [nº]'],
        ['waifu.topwaifus', ['topwaifus'], 'Quién tiene más waifus en el grupo.', 'topwaifus', { espera: 10_000 }],
    ]),
    ...paquete('Colección Pokémon', pokemon, [
        ['poke.pokemon', ['pokemon', 'poke'], 'Captura un Pokémon salvaje (cada 3 min).', 'pokemon', { ms: 30_000 }],
        ['poke.pokedex', ['pokedex'], 'Tu equipo, su poder (CP) y su valor.', 'pokedex [@usuario] [página]'],
        ['poke.vender', ['vender'], 'Vende Pokémon (uno, repetidos o todos).', 'vender [nº|repetidos|todo]'],
        ['poke.duelo', ['duelo'], 'Combate Pokémon por turnos.', 'duelo @usuario [apuesta] [nº]'],
        ['poke.aceptar', ['aceptar'], 'Acepta un reto de duelo.', 'aceptar [nº]'],
        ['poke.rechazar', ['rechazar'], 'Rechaza un reto de duelo.', 'rechazar'],
        ['poke.entrenar', ['entrenar'], 'Sube nivel y CP (¡y evoluciona!). Con piedra no evoluciona.', 'entrenar [nº] · entrenar piedra [nº]', { ms: 30_000 }],
        ['poke.intercambiar', ['intercambiar'], 'Cambia un Pokémon (o guerrero con dbz) con alguien.', 'intercambiar [dbz] @usuario [tu nº] [su nº]'],
        ['poke.gimnasio', ['gimnasio'], 'Jefe legendario: el grupo lo ataca junto.', 'gimnasio', { grupo: true, ms: 30_000 }],
        ['poke.atacar', ['atacar'], 'Ataca al jefe del gimnasio.', 'atacar [nº]', { grupo: true }],
        ['poke.subasta', ['subasta'], 'Subasta tu Pokémon (3 min).', 'subasta [nº] [precio]', { grupo: true, ms: 30_000 }],
        ['poke.pujar', ['pujar'], 'Puja en la subasta del grupo.', 'pujar [cantidad]', { grupo: true }],
    ]),
    ...paquete('Dragon Ball Z', dbz, [
        ['dbz.invocar', ['invocar'], 'Shenlong te da un guerrero al azar (cada 3 min).', 'invocar'],
        ['dbz.guerreros', ['guerreros'], 'Tu colección de guerreros.', 'guerreros [@usuario] [página]'],
        ['dbz.album', ['dbzalbum'], 'Tu álbum: cuántos tienes de cada rareza.', 'dbzalbum'],
        ['dbz.info', ['dbzinfo'], 'Ficha de un personaje.', 'dbzinfo [nombre]'],
        ['dbz.vender', ['dbzvender'], 'Vende guerreros (uno, repetidos o todos).', 'dbzvender [nº|repetidos|todo]'],
        ['dbz.duelo', ['dbzduelo'], 'Duelo de guerreros.', 'dbzduelo @usuario [apuesta] [nº]'],
        ['dbz.aceptar', ['dbzaceptar'], 'Acepta un reto DBZ.', 'dbzaceptar [nº]'],
        ['dbz.rechazar', ['dbzrechazar'], 'Rechaza un reto DBZ.', 'dbzrechazar'],
    ]),
    ...paquete('Juegos de grupo', juegos, [
        ['juego.trivia', ['trivia'], 'Pregunta con 4 opciones: el primero que acierta gana.', 'trivia', { espera: 10_000 }],
        ['juego.adivina', ['adivina'], 'Adivina la película por emojis o el Pokémon por su silueta.', 'adivina [pokemon]', { espera: 10_000, ms: 30_000 }],
        ['juego.ahorcado', ['ahorcado'], 'Adivinen la palabra letra por letra.', 'ahorcado', { espera: 10_000 }],
        ['juego.mates', ['mates'], 'Reto de cuentas: el primero que responde gana.', 'mates', { espera: 5_000 }],
        ['juego.mix', ['mix'], 'Palabra desordenada: el primero que la ordena gana.', 'mix', { espera: 5_000 }],
        ['juego.wordle', ['wordle'], 'La palabra secreta del día: el primero gana ¥20.000.', 'wordle [palabra]'],
        ['juego.encuesta', ['encuesta'], 'Votación en el grupo.', 'encuesta Pregunta | op1 | op2'],
        ['juego.votar', ['votar'], 'Vota en la encuesta (sin número: resultados).', 'votar [nº]'],
        ['juego.verdad', ['verdad'], 'Verdad para alguien.', 'verdad [@usuario]'],
        ['juego.reto', ['reto'], 'Reto para alguien.', 'reto [@usuario]'],
        ['juego.vr', ['vr'], 'Verdad o reto al azar.', 'vr [@usuario]'],
        ['juego.verdad18', ['verdad18'], '🔞 Verdad picante (con #18on).', 'verdad18 [@usuario]', { grupo: true }],
        ['juego.reto18', ['reto18'], '🔞 Reto picante (con #18on).', 'reto18 [@usuario]', { grupo: true }],
        ['juego.yonunca18', ['yonunca18'], '🔞 Yo nunca (con #18on).', 'yonunca18', { grupo: true }],
        ['juego.carrera', ['carrera'], 'Carrera de caballos: el ganador se lleva el pozo.', 'carrera [apuesta]', { grupo: true }],
        ['juego.bingo', ['bingo'], 'Bingo del grupo: el primero en completar gana el pozo.', 'bingo [apuesta]', { grupo: true }],
        ['juego.unirme', ['unirme'], 'Únete a la carrera, bingo o mafia abierta.', 'unirme', { grupo: true }],
        ['juego.iniciar', ['iniciar'], 'Empieza la carrera, bingo o mafia.', 'iniciar', { grupo: true }],
        ['juego.bomba', ['bomba'], 'Papa caliente: ¡que no te explote!', 'bomba', { grupo: true }],
        ['juego.pasar', ['pasar'], 'Pasa la bomba a alguien.', 'pasar @usuario', { grupo: true }],
        ['juego.secuestrar', ['secuestrar'], 'Silencia a alguien hasta 10 min (pide rescate).', 'secuestrar @usuario [rescate]', { grupo: true }],
        ['juego.rescatar', ['rescatar'], 'Paga el rescate y libera al compañero.', 'rescatar @usuario', { grupo: true }],
        ['juego.protegerme', ['protegerme'], 'Escudo de 10 min contra secuestros (¥2.000).', 'protegerme'],
        ['juego.tresenraya', ['tresenraya', 'triqui'], 'Triqui contra el bot o contra alguien.', 'tresenraya [@usuario] [apuesta]'],
    ]),
    ...paquete('Juegos de grupo', mafia, [
        ['juego.mafia', ['mafia'], 'Roles secretos por privado: ¡descubran a la mafia! (4-12)', 'mafia [crear|unirme|iniciar]'],
    ]),
    ...paquete('Juegos de grupo', ajedrez, [
        ['juego.ajedrez', ['ajedrez'], 'Ajedrez entre dos.', 'ajedrez @usuario · ajedrez rendirse'],
        ['juego.mover', ['mover'], 'Mueve en tu partida de ajedrez.', 'mover e2e4'],
    ]),
    ...paquete('Juegos de grupo', comunidad, [
        ['juego.mazmorra', ['mazmorra'], 'Sube los 100 pisos de Aincrad.', 'mazmorra [perfil|curar|top]'],
        ['juego.clan', ['clan'], 'Equipos con banco propio y guerra semanal.', 'clan [crear|unirme|depositar|salir]'],
        ['juego.clanes', ['clanes'], 'Ranking de la guerra de clanes.', 'clanes'],
    ]),
    ...paquete('Social y comunidad', social, [
        ['social.casar', ['casar'], 'Propón matrimonio (necesitas 💍).', 'casar @usuario'],
        ['social.acepto', ['acepto'], 'Acepta una propuesta de matrimonio.', 'acepto'],
        ['social.rechazo', ['rechazo'], 'Rechaza una propuesta de matrimonio.', 'rechazo'],
        ['social.pareja', ['pareja'], 'Tu matrimonio y la cuenta compartida.', 'pareja [depositar|retirar N]'],
        ['social.divorcio', ['divorcio'], 'Divórciate (la cuenta se reparte).', 'divorcio'],
        ['social.bff', ['bff'], 'Propón ser mejores amigos.', 'bff @usuario'],
        ['social.unbff', ['unbff'], 'Deja de ser BFF.', 'unbff'],
        ['social.aceptarbff', ['aceptarbff'], 'Acepta ser BFF.', 'aceptarbff'],
        ['social.rechazarbff', ['rechazarbff'], 'Rechaza ser BFF.', 'rechazarbff'],
        ['social.confesion', ['confesion', 'confesión'], 'Escríbela en mi PRIVADO y la publico anónima.', 'confesion [texto]'],
        ['social.cumple', ['cumple'], 'Guarda tu cumpleaños (ese día: regalo 🎁).', 'cumple dd/mm'],
        ['social.cumples', ['cumples'], 'Próximos cumpleaños del grupo.', 'cumples'],
        ['social.nivel', ['nivel'], 'Tu nivel por escribir en el grupo.', 'nivel [@usuario]', { grupo: true }],
        ['social.niveles', ['niveles'], 'Top de niveles del grupo.', 'niveles', { grupo: true }],
        ['social.logros', ['logros'], 'Medallas que ganas jugando.', 'logros [@usuario]'],
        ['social.reglas', ['reglas'], 'Mira las reglas del grupo.', 'reglas', { grupo: true }],
        ['social.afk', ['afk'], 'Avisa que estás ausente.', 'afk [motivo]', { grupo: true }],
        ['social.ship', ['ship'], 'Porcentaje de compatibilidad. 💘', 'ship @usuario [@usuario]'],
    ]),
];
