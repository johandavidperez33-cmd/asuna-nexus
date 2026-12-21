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
const herramientas = () => import('./builtin/herramientas.ts');
const ia = () => import('./builtin/ia.ts');
const internet = () => import('./builtin/internet.ts');
const imagenes = () => import('./builtin/imagenes.ts');
const red = () => import('./builtin/red.ts');
const admin = () => import('./builtin/admin.ts');
import { SFW, NSFW } from './lib/gifs.ts';

const TODOS: Registro[] = [
    ...paquete('Admins del grupo', admin, [
        ['admin.kick', ['kick', 'sacar', 'echar'], 'Saca a alguien del grupo.', 'kick @usuario', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.add', ['add', 'agregar'], 'Agrega un número al grupo.', 'add 573001234567', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.promote', ['promote', 'daradmin'], 'Hace admin a alguien.', 'promote @usuario', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.demote', ['demote', 'quitaradmin'], 'Le quita el admin a alguien.', 'demote @usuario', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.abrir', ['abrir', 'open'], 'Abre el grupo: todos escriben.', 'abrir', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.cerrar', ['cerrar', 'close'], 'Cierra el grupo: solo admins escriben.', 'cerrar', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.nombre', ['setname', 'nombregrupo'], 'Cambia el nombre del grupo.', 'setname [nombre]', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.desc', ['setdesc', 'descripcion'], 'Cambia la descripción del grupo.', 'setdesc [texto]', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.link', ['link', 'enlace'], 'Link de invitación del grupo.', 'link', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.revoke', ['revoke', 'nuevolink'], 'Anula el link y crea uno nuevo.', 'revoke', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.todos', ['todos', 'tagall'], 'Menciona a todos con una lista.', 'todos [mensaje]', { permiso: 'admin', grupo: true, espera: 30_000 }],
        ['admin.hidetag', ['hidetag', 'aviso', 'n'], 'Avisa a todos sin mostrar la lista.', 'hidetag [mensaje]', { permiso: 'admin', grupo: true, espera: 30_000 }],
        ['admin.del', ['del', 'borrar'], 'Borra el mensaje que respondas.', 'del (respondiendo)', { permiso: 'admin', grupo: true }],
        ['admin.warn', ['warn', 'advertir'], 'Advertencia; a la 3ª sale del grupo.', 'warn @usuario', { permiso: 'admin', grupo: true, ms: 20_000 }],
        ['admin.unwarn', ['unwarn', 'quitaradv'], 'Quita una advertencia.', 'unwarn @usuario', { permiso: 'admin', grupo: true }],
        ['admin.advertencias', ['advertencias'], 'Lista de advertencias del grupo.', 'advertencias', { permiso: 'admin', grupo: true }],
        ['admin.mute', ['mute', 'silenciar'], 'Borra lo que escriba alguien por unos minutos.', 'mute @usuario [min]', { permiso: 'admin', grupo: true }],
        ['admin.unmute', ['unmute'], 'Quita el silencio.', 'unmute @usuario', { permiso: 'admin', grupo: true }],
        ['admin.antilink', ['antilink'], 'Prohíbe todos los links (kick = además lo saca).', 'antilink on/off/kick', { permiso: 'admin', grupo: true }],
        ['admin.bienvenida', ['bienvenida', 'welcome'], 'Saludo a los que entran.', 'bienvenida on/off/[texto]', { permiso: 'admin', grupo: true }],
        ['admin.despedida', ['despedida'], 'Mensaje cuando alguien sale.', 'despedida on/off/[texto]', { permiso: 'admin', grupo: true }],
        ['admin.bot', ['bot'], 'Apaga o prende el bot en este grupo.', 'bot off / bot on', { permiso: 'admin', grupo: true }],
        ['admin.mas18', ['18on', '18off'], 'Activa o apaga los +18 en el grupo.', '18on / 18off', { permiso: 'admin', grupo: true }],
        ['admin.mayor18', ['mayor18'], 'Confirma que eres mayor de 18 (necesario para los +18).', 'mayor18 / mayor18 no'],
        ['admin.admins', ['admins'], 'Llama a los admins del grupo.', 'admins [motivo]', { grupo: true, espera: 60_000 }],
    ]),
    ...paquete('Owner', admin, [
        ['owner.subbots', ['subbots', 'bots'], 'Lista de sub-bots con su estado.', 'subbots', { permiso: 'owner' }],
        ['owner.apagarsub', ['apagarsub'], 'Apaga un sub-bot (o todos).', 'apagarsub [nº|todos]', { permiso: 'owner', ms: 60_000 }],
        ['owner.prendersub', ['prendersub'], 'Prende un sub-bot.', 'prendersub [nº]', { permiso: 'owner', ms: 60_000 }],
        ['owner.borrarsub', ['borrarsub'], 'Borra un sub-bot.', 'borrarsub [nº] confirmar', { permiso: 'owner', ms: 60_000 }],
        ['owner.reiniciar', ['reiniciar'], 'Reinicia este bot o un sub-bot.', 'reiniciar [nº]', { permiso: 'owner', ms: 60_000 }],
        ['owner.pausasubs', ['pausasubs'], 'Pausa o activa TODOS los sub-bots.', 'pausasubs on/off', { permiso: 'owner' }],
        ['owner.modo', ['modo'], 'Cómo camina este bot.', 'modo publico/privado/grupos/chats/pausa', { permiso: 'owner' }],
        ['owner.prefijo', ['prefijo'], 'Cambia el prefijo de este bot.', 'prefijo [símbolo]', { permiso: 'owner' }],
        ['owner.bloquear', ['bloquear', 'block'], 'Alguien ya no puede usar el bot.', 'bloquear @usuario', { permiso: 'owner' }],
        ['owner.desbloquear', ['desbloquear', 'unblock'], 'Vuelve a dejar usar el bot.', 'desbloquear @usuario', { permiso: 'owner' }],
        ['owner.addmoney', ['addmoney'], 'Le da dinero a alguien (max = infinito).', 'addmoney @usuario [cantidad|max]', { permiso: 'owner' }],
        ['owner.quitar', ['quitar'], 'Le quita dinero a alguien.', 'quitar @usuario [cantidad]', { permiso: 'owner' }],
        ['owner.bc', ['bc', 'difundir'], 'Mensaje a todos los grupos de este bot.', 'bc [mensaje]', { permiso: 'owner', ms: 15 * 60_000, prio: 4 }],
        ['owner.salir', ['salir', 'leave'], 'El bot se sale de este grupo.', 'salir', { permiso: 'owner', grupo: true }],
        ['owner.apagarcmd', ['apagarcmd'], 'Apaga un comando para todos.', 'apagarcmd [comando]', { permiso: 'owner' }],
        ['owner.prendercmd', ['prendercmd'], 'Prende un comando apagado.', 'prendercmd [comando]', { permiso: 'owner' }],
        ['owner.grupos', ['grupos'], 'Grupos donde está este bot.', 'grupos', { permiso: 'owner' }],
    ]),
    ...paquete('Sub-bots', admin, [
        ['sub.apagar', ['apagarbot', 'offbot', 'subbotoff'], 'Dueños: apaga TU sub-bot en todos lados.', 'apagarbot'],
        ['sub.prender', ['prenderbot', 'onbot', 'subboton'], 'Dueños: prende TU sub-bot.', 'prenderbot'],
        ['sub.modo', ['modobot'], 'Dueños: a quién responde tu sub-bot.', 'modobot publico/privado/grupos/chats'],
        ['sub.prefijo', ['prefijobot'], 'Dueños: prefijo de tu sub-bot.', 'prefijobot [símbolo]'],
        ['sub.info', ['mibot'], 'Dueños: estado y opciones de tu sub-bot.', 'mibot'],
        ['sub.desvincular', ['desvincular'], 'Dueños: desconecta tu sub-bot para siempre.', 'desvincular confirmar', { ms: 30_000 }],
    ]),
    {
        ficha: { id: 'ping', version: '1.0.0', nombres: ['ping'], descripcion: 'Mide cuánto tarda el bot en responder.', uso: 'ping', categoria: 'Utilidades', permiso: 'todos', timeoutMs: 5_000, prioridad: 2, enfriamientoMs: 3_000 },
        cargar: () => import('./builtin/ping.ts'),
    },
    {
        ficha: { id: 'menu', version: '1.0.0', nombres: ['menu', 'menú', 'help', 'ayuda', ...Array.from({ length: 13 }, (_, i) => String(i + 1)), ...Array.from({ length: 9 }, (_, i) => '0' + (i + 1))], descripcion: 'Muestra los comandos.', uso: 'menu', categoria: 'Utilidades', permiso: 'todos', timeoutMs: 5_000, prioridad: 2, enfriamientoMs: 5_000 },
        cargar: () => import('./builtin/menu.ts'),
    },
    {
        ficha: { id: 'subbot.code', version: '1.0.0', nombres: ['code', 'subbot', 'serbot'], descripcion: 'Vincula tu número como sub-bot (te da un código).', uso: 'code', categoria: 'Sub-bots', permiso: 'todos', timeoutMs: 90_000, prioridad: 2, enfriamientoMs: 120_000 },
        cargar: () => import('./builtin/subbot.ts'),
    },
    {
        ficha: { id: 'subbot.web', version: '1.0.0', nombres: ['vincular'], descripcion: 'Vincula tu número desde la página asunabot.com/vincular.', uso: 'vincular', categoria: 'Sub-bots', permiso: 'todos', timeoutMs: 90_000, prioridad: 2, enfriamientoMs: 5_000 },
        cargar: () => import('./builtin/vincular.ts'),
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
        ficha: { id: 'media.play', version: '1.0.0', nombres: ['play', 'musica', 'música'], descripcion: 'Busca una canción en YouTube y la manda en audio.', uso: 'play [canción o link]', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 13 * 60_000, prioridad: 3, enfriamientoMs: 20_000 },
        cargar: () => import('./builtin/descargas.ts'),
    },
    {
        ficha: { id: 'media.video', version: '1.0.0', nombres: ['video', 'ytmp4'], descripcion: 'Busca un video en YouTube y lo manda (máx. 480p).', uso: 'video [nombre o link]', categoria: 'Multimedia', permiso: 'todos', timeoutMs: 13 * 60_000, prioridad: 3, enfriamientoMs: 30_000 },
        cargar: () => import('./builtin/descargas.ts'),
    },
    ...paquete('Perfil y economía', economia, [
        ['economia.balance', ['balance', 'bal', 'saldo'], 'Tu saldo de monedas y banco.', 'balance [@usuario]'],
        ['economia.daily', ['daily', 'diario'], 'Reclama $30.000 cada 24 h (más con racha 🔥).', 'daily'],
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
        ['casino.loteria', ['loteria', 'lotería'], 'Boleto $1.000, premio $15.000.', 'loteria [1-20]'],
        ['casino.apostar', ['apostar'], 'Ruleta en vivo para el grupo.', 'apostar [rojo/negro/par/impar/0-36] [cant.]'],
        ['casino.girar', ['girar'], 'Gira la ruleta del grupo.', 'girar'],
        ['casino.millonario', ['millonario'], '¿Quién quiere ser millonario? 10 preguntas, hasta $50.000.', 'millonario', { espera: 30_000 }],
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
        ['poke.pokeinfo', ['pokeinfo', 'pinfo'], 'Ficha completa de un Pokémon: tipos, stats y descripción.', 'pokeinfo [nombre o nº]', { ms: 30_000, espera: 5_000 }],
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
        ['juego.wordle', ['wordle'], 'La palabra secreta del día: el primero gana $20.000.', 'wordle [palabra]'],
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
        ['juego.protegerme', ['protegerme'], 'Escudo de 10 min contra secuestros ($2.000).', 'protegerme'],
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
    ...paquete('Multimedia', red, [
        ['red.dl', ['dl', 'descargar'], 'Descarga de TikTok, Instagram, Facebook, X, YouTube y canciones de Spotify.', 'dl [link]', { ms: 200_000, prio: 3, espera: 20_000 }],
        ['red.mediafire', ['mediafire'], 'Descarga archivos de MediaFire (máx. 60 MB).', 'mediafire [link]', { ms: 200_000, prio: 3, espera: 30_000 }],
        ['red.tiktok', ['tiktok', 'tt'], 'Busca en TikTok y manda un video del tema.', 'tiktok [tema]', { ms: 90_000, prio: 3, espera: 15_000 }],
        ['red.imagen', ['imagen', 'img2', 'foto'], 'Busca y envía imágenes (1 a 5).', 'imagen [búsqueda] [1-5]', { ms: 90_000, prio: 3, espera: 10_000 }],
        ['red.youtube', ['youtube', 'yt'], 'YouTube en el chat: elige un video y lo mando.', 'youtube [búsqueda]', { ms: 60_000, prio: 3, espera: 10_000 }],
        ['red.buscarsticker', ['buscarsticker'], 'Busco stickers en internet.', 'buscarsticker [tema]', { ms: 90_000, prio: 3, espera: 15_000 }],
        ['red.pack', ['pack'], 'Pack de 5 stickers de un tema, o pon nombre a tu propio pack.', 'pack [tema] / pack crear [nombre]', { ms: 120_000, prio: 3, espera: 30_000 }],
    ]),
    ...paquete('Utilidades', ia, [
        ['ia.preguntar', ['ia', 'asuna', 'gpt'], 'Pregúntale lo que quieras a la inteligencia artificial.', 'ia [pregunta]', { ms: 70_000, espera: 8_000 }],
        ['ia.resumen', ['resumen'], 'La IA resume lo último que se habló en el grupo.', 'resumen', { ms: 70_000, espera: 60_000, grupo: true }],
        ['ia.roast', ['roast'], 'Una burla graciosa y sin groserías.', 'roast [@usuario] [dato]', { ms: 70_000, espera: 15_000 }],
        ['ia.historia', ['historia'], 'Historia entre todos: cada uno escribe y la IA continúa.', 'historia [texto] / historia fin', { ms: 70_000, espera: 8_000 }],
        ['ia.traducir', ['traducir', 'tr'], 'Traduce un texto o el mensaje que respondas.', 'traducir [idioma] [texto]', { ms: 30_000, espera: 3_000 }],
        ['ia.imaginar', ['imaginar'], 'Creo una imagen con IA.', 'imaginar [texto]', { ms: 90_000, prio: 3, espera: 20_000 }],
    ]),
    ...paquete('Utilidades', imagenes, [
        ['img.ttp', ['ttp'], 'Texto en sticker de color.', 'ttp [texto]', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.attp', ['attp'], 'Texto en sticker animado que cambia de color.', 'attp [texto]', { ms: 60_000, prio: 3, espera: 8_000 }],
        ['img.brat', ['brat'], 'El sticker de moda: letras negras sobre fondo verde.', 'brat [texto]', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.qc', ['qc'], 'Convierte un mensaje en sticker de cita.', 'qc (respondiendo un mensaje)', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.emojimix', ['emojimix'], 'Mezclo dos emojis en un sticker.', 'emojimix 😂+🔥', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.togif', ['togif'], 'Convierte un sticker en imagen (los animados aún no).', 'togif (respondiendo un sticker)', { ms: 40_000, prio: 3, espera: 5_000 }],
        ['img.wm', ['wm'], 'Cambia el nombre del pack y el autor de un sticker.', 'wm [nombre] | [autor]', { ms: 20_000, espera: 3_000 }],
        ['img.ss', ['ss'], 'Sticker de un video con su sonido (va justo después).', 'ss (respondiendo un video)', { ms: 150_000, prio: 3, espera: 15_000 }],
        ['img.sr', ['sr', 'sr1', 'sr2', 'sr3', 'sr4', 'sr5', 'sr6', 'sr7', 'sr8', 'sr9'], 'Responde con un sticker guardado (sr guardar / lista / nombre).', 'sr [nombre] / sr guardar [nombre] / sr lista', { ms: 20_000, espera: 2_000 }],
        ['img.blur', ['blur'], 'Desenfoca una foto (o la de perfil de quien menciones).', 'blur (foto o @usuario)', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.gris', ['gris'], 'Foto en blanco y negro.', 'gris (foto o @usuario)', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.pixelar', ['pixelar'], 'Foto pixelada.', 'pixelar (foto o @usuario)', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.carcel', ['carcel', 'cárcel'], 'Pone a alguien tras las rejas.', 'carcel (foto o @usuario)', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.rip', ['rip'], 'Foto de descanse en paz.', 'rip (foto o @usuario)', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.wasted', ['wasted'], 'Efecto WASTED.', 'wasted (foto o @usuario)', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.trigger', ['trigger'], 'GIF TRIGGERED con la foto.', 'trigger (foto o @usuario)', { ms: 90_000, prio: 3, espera: 10_000 }],
        ['img.petpet', ['petpet'], 'GIF de palmaditas con la foto.', 'petpet (foto o @usuario)', { ms: 90_000, prio: 3, espera: 10_000 }],
        ['img.drake', ['drake'], 'Meme de dos opciones.', 'drake [no] | [sí]', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.tweet', ['tweet'], 'Tarjeta tipo tweet con tu nombre.', 'tweet [texto]', { ms: 60_000, prio: 3, espera: 5_000 }],
        ['img.hd', ['hd'], 'Agranda una foto y la deja más nítida.', 'hd (respondiendo una foto)', { ms: 90_000, prio: 3, espera: 15_000 }],
        ['img.pdf', ['pdf'], 'Junta fotos en un PDF (pdf … y luego pdf listo).', 'pdf / pdf listo', { ms: 60_000, prio: 3, espera: 2_000 }],
    ]),
    ...paquete('Utilidades', internet, [
        ['net.clima', ['clima'], 'El tiempo de ahora y de hoy en cualquier ciudad.', 'clima [ciudad]', { ms: 30_000, espera: 5_000 }],
        ['net.dolar', ['dolar', 'dólar'], 'Precio del dólar hoy y conversor.', 'dolar [cantidad]', { ms: 30_000, espera: 5_000 }],
        ['net.cripto', ['cripto'], 'Precio de Bitcoin, Ethereum y más.', 'cripto [moneda]', { ms: 30_000, espera: 5_000 }],
        ['net.anime', ['anime'], 'Ficha de un anime con su imagen.', 'anime [nombre]', { ms: 30_000, espera: 5_000 }],
        ['net.letra', ['letra'], 'La letra de una canción.', 'letra [artista - canción]', { ms: 30_000, espera: 5_000 }],
        ['net.festivos', ['festivos'], 'Próximos festivos de un país.', 'festivos [país]', { ms: 30_000, espera: 5_000 }],
        ['net.noticias', ['noticias'], 'Titulares del día o de un tema.', 'noticias [tema]', { ms: 30_000, espera: 5_000 }],
        ['net.partidos', ['partidos'], 'Fútbol: partidos de hoy y resultados en vivo.', 'partidos [liga]', { ms: 30_000, espera: 5_000 }],
        ['net.tabla', ['tabla'], 'Tabla de posiciones de una liga.', 'tabla [liga]', { ms: 30_000, espera: 5_000 }],
        ['net.miequipo', ['miequipo'], 'Guarda tu equipo y mira si juega hoy.', 'miequipo [equipo]', { ms: 60_000, espera: 10_000 }],
        ['net.polla', ['polla'], 'Apuesta monedas a un partido: los que aciertan se reparten el pozo.', 'polla [nº] [local/empate/visita] [monto]', { ms: 60_000, espera: 5_000, grupo: true }],
        ['net.web', ['web'], 'Navegador: busca en internet y abre páginas.', 'web [búsqueda o link]', { ms: 40_000, espera: 2_000 }],
        ['net.voz', ['voz', 'tts'], 'Convierte el texto en nota de voz.', 'voz [idioma] [texto]', { ms: 30_000, espera: 5_000 }],
        ['net.qr', ['qr'], 'Crea un código QR.', 'qr [texto o link]', { ms: 30_000, espera: 5_000 }],
        ['net.memes', ['memes', 'meme'], 'Un meme al azar.', 'memes', { ms: 30_000, espera: 5_000 }],
    ]),
    ...paquete('Utilidades', herramientas, [
        ['util.buscar', ['buscar'], 'Te digo qué comando sirve para lo que quieres hacer.', 'buscar [qué quieres hacer]', { espera: 2_000 }],
        ['util.memoria', ['memoria'], 'Lo que Asuna recuerda del grupo (memoria recuerda que …).', 'memoria / memoria recuerda que [dato]', { espera: 2_000 }],
        ['util.olvidame', ['olvidame', 'olvídame'], 'Borra lo que le enseñaste a Asuna.', 'olvidame', { espera: 2_000 }],
        ['util.sub', ['sub'], 'Dueños de sub-bot: apaga o enciende TU sub-bot en este grupo.', 'sub off / sub on', { grupo: true }],
        ['util.guardaraudio', ['guardaraudio'], 'Responde una nota de voz: cuando alguien escriba esa palabra, la mando.', 'guardaraudio [palabra]', { grupo: true, espera: 3_000 }],
        ['util.audios', ['audios'], 'Lista los audios guardados del grupo.', 'audios', { grupo: true }],
        ['util.borraraudio', ['borraraudio'], 'Borra un audio guardado.', 'borraraudio [palabra]', { grupo: true }],
        ['util.probar', ['probar'], 'Tarjeta de prueba con tus datos.', 'probar'],
        ['util.dado', ['dado'], 'Tira un dado (2 a 100 caras).', 'dado [caras]', { espera: 2_000 }],
        ['util.recordar', ['recordar'], 'Te aviso cuando pase el tiempo o a una hora.', 'recordar [10m/2h/8pm] [texto]', { espera: 2_000 }],
        ['util.reportar', ['reportar'], 'Avisa a los admins por privado, sin que el grupo se entere.', 'reportar @usuario [motivo]', { grupo: true, ms: 30_000, espera: 30_000 }],
        ['util.calcular', ['calcular', 'calc'], 'Calculadora.', 'calcular [operación]'],
        ['util.elegir', ['elegir'], 'Elijo por ti entre varias opciones.', 'elegir a | b | c'],
        ['util.bola8', ['bola8'], 'La bola mágica responde.', 'bola8 [pregunta]'],
        ['util.chiste', ['chiste'], 'Te cuento un chiste.', 'chiste'],
        ['util.simp', ['simp'], 'Medidor de simp.', 'simp [@usuario]'],
        ['util.otaku', ['otaku'], 'Medidor de otaku.', 'otaku [@usuario]'],
        ['util.sigma', ['sigma'], 'Medidor de sigma.', 'sigma [@usuario]'],
        ['util.gamer', ['gamer'], 'Medidor de gamer.', 'gamer [@usuario]'],
        ['util.top5', ['top5'], 'Top 5 del grupo con personas al azar.', 'top5 [tema]', { grupo: true, espera: 5_000 }],
        ['util.frase', ['frase'], 'Una frase al azar.', 'frase'],
        ['util.horoscopo', ['horoscopo', 'horóscopo'], 'Tu horóscopo del día (para divertirse).', 'horoscopo [signo]'],
        ['util.nota', ['nota', 'notas'], 'Notas y listas del grupo.', 'nota [texto] / nota listo [nº] / nota borrar [nº]'],
        ['util.picoyplaca', ['picoyplaca'], 'Pico y placa (aún no disponible).', 'picoyplaca [ciudad]'],
        ['util.captura', ['captura'], 'Foto de una página web (necesita navegador en el servidor).', 'captura [link]'],
        ['util.nav', ['nav'], 'Navegador con fotos (necesita navegador en el servidor).', 'nav [link o búsqueda]'],
    ]),
];

/** Categoría final de cada comando (para el menú). Lo que no aparece aquí conserva la suya. */
const DIVERSION = new Set(['util.dado', 'util.elegir', 'util.bola8', 'util.chiste', 'util.simp', 'util.otaku', 'util.sigma', 'util.gamer', 'util.top5', 'util.frase', 'util.horoscopo', 'ia.roast', 'util.probar']);
function categoriaFinal(id: string, actual: string): string {
    if (id.startsWith('gif18.') || id.endsWith('18') && id.startsWith('juego.') || id === 'admin.mayor18') return 'Interacciones +18';
    if (DIVERSION.has(id)) return 'Diversión';
    if (id === 'util.sub') return 'Sub-bots';
    if (id === 'img.pdf') return 'Herramientas';
    if (['media.sticker', 'media.toimg', 'red.buscarsticker', 'red.pack'].includes(id) || id.startsWith('img.')) return 'Stickers e imágenes';
    if (actual === 'Multimedia') return 'Descargas';
    if (id.startsWith('ia.')) return 'Inteligencia artificial';
    if (id.startsWith('net.') || id.startsWith('internet.')) return 'Internet y deportes';
    if (actual === 'Utilidades') return 'Herramientas';
    return actual;
}

export const REGISTROS: Registro[] = TODOS.map((r) => ({ ...r, ficha: { ...r.ficha, categoria: categoriaFinal(r.ficha.id, r.ficha.categoria) } }));
