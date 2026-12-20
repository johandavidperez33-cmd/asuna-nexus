// Consultas a internet (servicios gratis y sin clave): clima, dólar, cripto, anime, letras, festivos,
// noticias, fútbol (ESPN), polla, buscador web, voz, QR y memes. Todo con tiempo máximo y tamaño máximo.
import type { Contexto } from '../runtime.ts';
import { dinero, cobrar, pagar, cantidad, traer, traerJson, elegir, HORA, DIA } from '../lib/comun.ts';

const P = (ctx: Contexto) => ctx.prefijo;
const caido = (ctx: Contexto, que: string) => ctx.responder(`😵 ${que} no respondió. Intenta en un rato.`);
const limpiarHtml = (s: string) => s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const fechaCol = (t = Date.now()) => new Date(t - 5 * HORA).toISOString().slice(0, 10);

// ── Clima (Open-Meteo) ───────────────────────────────────────
const CLIMA: Record<number, string> = { 0: '☀️ Despejado', 1: '🌤️ Casi despejado', 2: '⛅ Parcialmente nublado', 3: '☁️ Nublado', 45: '🌫️ Niebla', 48: '🌫️ Niebla', 51: '🌦️ Llovizna', 53: '🌦️ Llovizna', 55: '🌦️ Llovizna fuerte', 61: '🌧️ Lluvia débil', 63: '🌧️ Lluvia', 65: '🌧️ Lluvia fuerte', 80: '🌦️ Chubascos', 81: '🌧️ Chubascos', 82: '⛈️ Chubascos fuertes', 95: '⛈️ Tormenta', 96: '⛈️ Tormenta con granizo', 99: '⛈️ Tormenta con granizo' };

async function clima(ctx: Contexto, ciudad: string): Promise<void> {
    if (!ciudad) return ctx.responder(`🌦️ Ej: *${P(ctx)}clima Medellín*`);
    try {
        const g = await traerJson<{ results?: { name: string; country?: string; admin1?: string; latitude: number; longitude: number }[] }>(
            `https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&name=${encodeURIComponent(ciudad.slice(0, 60))}`, ctx.senal);
        const l = g.results?.[0];
        if (!l) return ctx.responder('🔎 No encontré esa ciudad.');
        const w = await traerJson<{ current: { temperature_2m: number; apparent_temperature: number; relative_humidity_2m: number; weather_code: number; wind_speed_10m: number }; daily: { temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[] } }>(
            `https://api.open-meteo.com/v1/forecast?latitude=${l.latitude}&longitude=${l.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto`, ctx.senal);
        const c = w.current;
        await ctx.responder(`📍 *${l.name}*${l.admin1 ? `, ${l.admin1}` : ''}${l.country ? ` (${l.country})` : ''}\n\n${CLIMA[c.weather_code] ?? '🌡️'}\n🌡️ Ahora: *${Math.round(c.temperature_2m)}°C* (se siente ${Math.round(c.apparent_temperature)}°C)\n📈 Hoy: ${Math.round(w.daily.temperature_2m_min[0]!)}° / ${Math.round(w.daily.temperature_2m_max[0]!)}°\n☔ Lluvia: ${w.daily.precipitation_probability_max[0] ?? 0}%\n💧 Humedad: ${c.relative_humidity_2m}%\n💨 Viento: ${Math.round(c.wind_speed_10m)} km/h`);
    } catch { return caido(ctx, 'El servicio del clima'); }
}

// ── Dólar y cripto ───────────────────────────────────────────
async function dolar(ctx: Contexto): Promise<void> {
    try {
        const j = await traerJson<{ rates: Record<string, number> }>('https://open.er-api.com/v6/latest/USD', ctx.senal);
        const n = cantidad(ctx.args[0]) ?? 1;
        const f = (x: number, d = 2) => x.toLocaleString('es-CO', { maximumFractionDigits: d });
        await ctx.responder(`💵 *Dólar hoy*${n !== 1 ? ` (${f(n)} USD)` : ''}\n\n🇨🇴 COP: *$${f(n * j.rates.COP!, 0)}*\n🇲🇽 MXN: $${f(n * j.rates.MXN!)}\n🇦🇷 ARS: $${f(n * j.rates.ARS!)}\n🇵🇪 PEN: S/${f(n * j.rates.PEN!)}\n🇨🇱 CLP: $${f(n * j.rates.CLP!, 0)}\n🇻🇪 VES: Bs${f(n * j.rates.VES!)}\n🇪🇺 EUR: €${f(n * j.rates.EUR!)}\n\n_Referencia del mercado, no la de tu banco._`);
    } catch { return caido(ctx, 'El servicio del dólar'); }
}

const CRIPTOS: Record<string, string> = { btc: 'bitcoin', bitcoin: 'bitcoin', eth: 'ethereum', ethereum: 'ethereum', usdt: 'tether', sol: 'solana', solana: 'solana', bnb: 'binancecoin', xrp: 'ripple', doge: 'dogecoin', dogecoin: 'dogecoin', ada: 'cardano', ton: 'the-open-network', ltc: 'litecoin', trx: 'tron', pepe: 'pepe' };
async function cripto(ctx: Contexto): Promise<void> {
    const pedida = ctx.args[0]?.toLowerCase();
    const ids = pedida ? [CRIPTOS[pedida] ?? pedida] : ['bitcoin', 'ethereum', 'solana', 'tether'];
    try {
        const j = await traerJson<Record<string, { usd: number; cop?: number; usd_24h_change?: number }>>(
            `https://api.coingecko.com/api/v3/simple/price?ids=${ids.map(encodeURIComponent).join(',')}&vs_currencies=usd,cop&include_24hr_change=true`, ctx.senal);
        const l = Object.entries(j);
        if (!l.length) return ctx.responder('🔎 No encontré esa moneda. Prueba *btc*, *eth*, *sol*…');
        await ctx.responder(`🪙 *Cripto*\n\n${l.map(([k, v]) => `*${k}*: $${v.usd.toLocaleString('es-CO')} USD${v.cop ? ` · $${Math.round(v.cop).toLocaleString('es-CO')} COP` : ''} ${(v.usd_24h_change ?? 0) >= 0 ? '📈' : '📉'} ${(v.usd_24h_change ?? 0).toFixed(1)}%`).join('\n')}`);
    } catch { return caido(ctx, 'CoinGecko'); }
}

// ── Anime, letras, festivos, noticias ────────────────────────
async function anime(ctx: Contexto, q: string): Promise<void> {
    if (!q) return ctx.responder(`🎌 Ej: *${P(ctx)}anime Sword Art Online*`);
    try {
        const j = await traerJson<{ data: { title: string; title_english?: string; episodes?: number; score?: number; status?: string; year?: number; genres?: { name: string }[]; synopsis?: string; images?: { jpg?: { large_image_url?: string } }; url?: string }[] }>(
            `https://api.jikan.moe/v4/anime?limit=1&sfw=true&q=${encodeURIComponent(q.slice(0, 80))}`, ctx.senal);
        const a = j.data[0];
        if (!a) return ctx.responder('🔎 No encontré ese anime.');
        const texto = `🎌 *${a.title}*${a.title_english && a.title_english !== a.title ? `\n_${a.title_english}_` : ''}\n\n⭐ ${a.score ?? '—'} · 📺 ${a.episodes ?? '?'} eps · 📅 ${a.year ?? '—'}\n🏷️ ${(a.genres ?? []).map((g) => g.name).join(', ') || '—'}\n📡 ${a.status ?? ''}\n\n${(a.synopsis ?? '').slice(0, 500)}${(a.synopsis ?? '').length > 500 ? '…' : ''}`;
        const img = a.images?.jpg?.large_image_url;
        if (img) {
            try { return await ctx.enviar({ image: await traer(img, ctx.senal, 3 * 1024 * 1024), caption: texto }); } catch { /* sin imagen */ }
        }
        await ctx.responder(texto);
    } catch { return caido(ctx, 'La base de anime'); }
}

async function letra(ctx: Contexto, q: string): Promise<void> {
    const [artista, cancion] = q.split(/\s+-\s+/);
    if (!artista || !cancion) return ctx.responder(`🎤 Ej: *${P(ctx)}letra Shakira - Hips Don't Lie*`);
    try {
        const j = await traerJson<{ lyrics?: string }>(`https://api.lyrics.ovh/v1/${encodeURIComponent(artista.trim())}/${encodeURIComponent(cancion.trim())}`, ctx.senal);
        if (!j.lyrics) return ctx.responder('🔎 No encontré esa letra.');
        await ctx.responder(`🎤 *${cancion.trim()}* — ${artista.trim()}\n\n${j.lyrics.trim().slice(0, 3500)}`);
    } catch { return ctx.responder('🔎 No encontré esa letra. Revisa el nombre (artista - canción).'); }
}

const PAISES: Record<string, string> = { colombia: 'CO', co: 'CO', mexico: 'MX', méxico: 'MX', mx: 'MX', argentina: 'AR', ar: 'AR', peru: 'PE', perú: 'PE', pe: 'PE', chile: 'CL', cl: 'CL', venezuela: 'VE', ve: 'VE', ecuador: 'EC', ec: 'EC', espana: 'ES', españa: 'ES', es: 'ES', usa: 'US', us: 'US', bolivia: 'BO', uruguay: 'UY', paraguay: 'PY', panama: 'PA', panamá: 'PA' };
async function festivos(ctx: Contexto): Promise<void> {
    const pais = PAISES[(ctx.args[0] ?? 'colombia').toLowerCase()] ?? 'CO';
    try {
        const j = await traerJson<{ date: string; localName: string }[]>(`https://date.nager.at/api/v3/NextPublicHolidays/${pais}`, ctx.senal);
        if (!j.length) return ctx.responder('📅 No encontré festivos para ese país.');
        await ctx.responder(`📅 *Próximos festivos (${pais})*\n\n${j.slice(0, 8).map((f) => `• ${f.date.slice(8, 10)}/${f.date.slice(5, 7)} — ${f.localName}`).join('\n')}`);
    } catch { return caido(ctx, 'El calendario de festivos'); }
}

async function noticias(ctx: Contexto, tema: string): Promise<void> {
    const url = tema
        ? `https://news.google.com/rss/search?q=${encodeURIComponent(tema.slice(0, 80))}&hl=es-419&gl=CO&ceid=CO:es-419`
        : 'https://news.google.com/rss?hl=es-419&gl=CO&ceid=CO:es-419';
    try {
        const xml = (await traer(url, ctx.senal, 2 * 1024 * 1024)).toString('utf8');
        const titulos = [...xml.matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>/g)].map((m) => limpiarHtml(m[1]!.replace(/<!\[CDATA\[|\]\]>/g, ''))).slice(0, 8);
        if (!titulos.length) return ctx.responder('📰 No encontré noticias de eso.');
        await ctx.responder(`📰 *Noticias${tema ? `: ${tema}` : ' de hoy'}*\n\n${titulos.map((t) => `• ${t}`).join('\n')}`);
    } catch { return caido(ctx, 'Google Noticias'); }
}

// ── Fútbol (API pública de ESPN) ─────────────────────────────
const LIGAS: Record<string, [string, string]> = {
    colombia: ['col.1', 'Liga BetPlay'], col: ['col.1', 'Liga BetPlay'], betplay: ['col.1', 'Liga BetPlay'],
    espana: ['esp.1', 'LaLiga'], españa: ['esp.1', 'LaLiga'], laliga: ['esp.1', 'LaLiga'],
    inglaterra: ['eng.1', 'Premier League'], premier: ['eng.1', 'Premier League'],
    italia: ['ita.1', 'Serie A'], alemania: ['ger.1', 'Bundesliga'], francia: ['fra.1', 'Ligue 1'],
    mexico: ['mex.1', 'Liga MX'], méxico: ['mex.1', 'Liga MX'], argentina: ['arg.1', 'Liga Argentina'], brasil: ['bra.1', 'Brasileirão'],
    mls: ['usa.1', 'MLS'], champions: ['uefa.champions', 'Champions League'], libertadores: ['conmebol.libertadores', 'Libertadores'],
    sudamericana: ['conmebol.sudamericana', 'Sudamericana'], europa: ['uefa.europa', 'Europa League'],
};
const liga = (s?: string) => LIGAS[(s ?? 'colombia').toLowerCase()] ?? null;

interface Evento { id: string; date: string; name: string; status: { type: { state: 'pre' | 'in' | 'post'; shortDetail: string; completed: boolean } }; competitions: { competitors: { homeAway: 'home' | 'away'; score?: string; winner?: boolean; team: { displayName: string; shortDisplayName?: string } }[] }[] }

export async function partidosDe(codigo: string, senal: AbortSignal, fecha?: string): Promise<Evento[]> {
    const j = await traerJson<{ events?: Evento[] }>(`https://site.api.espn.com/apis/site/v2/sports/soccer/${codigo}/scoreboard${fecha ? `?dates=${fecha.replace(/-/g, '')}` : ''}`, senal);
    return j.events ?? [];
}

function lineaPartido(e: Evento, i?: number): string {
    const cs = e.competitions[0]?.competitors ?? [];
    const loc = cs.find((x) => x.homeAway === 'home'); const vis = cs.find((x) => x.homeAway === 'away');
    const st = e.status.type;
    const marcador = st.state === 'pre' ? 'vs' : `*${loc?.score ?? 0} - ${vis?.score ?? 0}*`;
    const estado = st.state === 'in' ? `🔴 ${st.shortDetail}` : st.state === 'post' ? '✅ Final' : `🕒 ${new Date(new Date(e.date).getTime() - 5 * HORA).toISOString().slice(11, 16)} (COL)`;
    return `${i !== undefined ? `*${i + 1}.* ` : ''}${loc?.team.shortDisplayName ?? loc?.team.displayName} ${marcador} ${vis?.team.shortDisplayName ?? vis?.team.displayName}\n   ${estado}`;
}

async function partidos(ctx: Contexto): Promise<void> {
    const l = liga(ctx.args[0]);
    if (!l) return ctx.responder(`⚽ Ligas: ${Object.keys(LIGAS).filter((k, i, a) => a.findIndex((x) => LIGAS[x]![0] === LIGAS[k]![0]) === i).join(', ')}`);
    try {
        const ev = await partidosDe(l[0], ctx.senal);
        if (!ev.length) return ctx.responder(`⚽ *${l[1]}*: no hay partidos hoy.`);
        await ctx.responder(`⚽ *${l[1]}*\n\n${ev.slice(0, 15).map((e) => lineaPartido(e)).join('\n')}`);
    } catch { return caido(ctx, 'ESPN'); }
}

async function tabla(ctx: Contexto): Promise<void> {
    const l = liga(ctx.args[0]);
    if (!l) return ctx.responder(`📊 Ej: *${P(ctx)}tabla colombia*`);
    try {
        const j = await traerJson<{ children?: { name?: string; standings?: { entries?: { team: { shortDisplayName?: string; displayName: string }; stats: { name: string; value?: number }[] }[] } }[] }>(
            `https://site.api.espn.com/apis/v2/sports/soccer/${l[0]}/standings`, ctx.senal);
        const grupo = j.children?.[0];
        const filas = grupo?.standings?.entries ?? [];
        if (!filas.length) return ctx.responder('📊 No hay tabla disponible ahora.');
        const v = (e: (typeof filas)[number], n: string) => e.stats.find((s) => s.name === n)?.value ?? 0;
        const orden = filas.slice().sort((a, b) => v(b, 'points') - v(a, 'points') || v(b, 'pointDifferential') - v(a, 'pointDifferential'));
        await ctx.responder(`📊 *${l[1]}*${grupo?.name ? ` — ${grupo.name}` : ''}\n\n${orden.slice(0, 20).map((e, i) => `${i + 1}. ${e.team.shortDisplayName ?? e.team.displayName} — *${v(e, 'points')}* pts (${v(e, 'gamesPlayed')} PJ, ${v(e, 'pointDifferential') >= 0 ? '+' : ''}${v(e, 'pointDifferential')})`).join('\n')}`);
    } catch { return caido(ctx, 'ESPN'); }
}

async function miequipo(ctx: Contexto): Promise<void> {
    const nombre = ctx.args.join(' ').trim();
    if (nombre) {
        ctx.db.guardarDato('equipo', ctx.remitente, nombre.slice(0, 40));
        return ctx.responder(`⚽ Guardé *${nombre}* como tu equipo. Escribe *${P(ctx)}miequipo* para ver sus partidos de hoy.`);
    }
    const eq = ctx.db.dato<string>('equipo', ctx.remitente, '');
    if (!eq) return ctx.responder(`⚽ Primero dime tu equipo. Ej: *${P(ctx)}miequipo Nacional*`);
    const buscado = eq.toLowerCase();
    try {
        const codigos = [...new Set(Object.values(LIGAS).map((x) => x[0]))];
        const todos = (await Promise.all(codigos.map((c) => partidosDe(c, ctx.senal).catch(() => [] as Evento[])))).flat();
        const mios = todos.filter((e) => e.name.toLowerCase().includes(buscado) || e.competitions[0]?.competitors.some((c) => c.team.displayName.toLowerCase().includes(buscado)));
        await ctx.responder(mios.length ? `⚽ *${eq} hoy*\n\n${mios.map((e) => lineaPartido(e)).join('\n')}` : `⚽ *${eq}* no juega hoy en las ligas que reviso.`);
    } catch { return caido(ctx, 'ESPN'); }
}

// ── #polla: apuestas de monedas a partidos ───────────────────
interface Apuesta { jid: string; pick: 'home' | 'draw' | 'away'; monto: number }
interface Polla { liga: string; fecha: string; nombre: string; apuestas: Apuesta[]; pagada?: boolean }

async function liquidarPollas(ctx: Contexto): Promise<string[]> {
    const avisos: string[] = [];
    const abiertas = ctx.db.dato<string[]>('pollasAbiertas', ctx.chat, []);
    for (const id of abiertas) {
        const p = ctx.db.dato<Polla | null>('polla', ctx.chat + '|' + id, null);
        if (!p || p.pagada) continue;
        const e = (await partidosDe(p.liga, ctx.senal, p.fecha).catch(() => [])).find((x) => x.id === id);
        if (!e?.status.type.completed) {
            if (Date.now() - new Date(p.fecha).getTime() < 3 * DIA) continue;
            // Partido suspendido o sin dato después de 3 días: se devuelve todo.
            p.apuestas.forEach((a) => pagar(ctx, a.monto, a.jid));
            avisos.push(`↩️ *${p.nombre}*: sin resultado, devolví las apuestas.`);
        } else {
            const cs = e.competitions[0]!.competitors;
            const loc = Number(cs.find((c) => c.homeAway === 'home')?.score ?? 0); const vis = Number(cs.find((c) => c.homeAway === 'away')?.score ?? 0);
            const gana: Apuesta['pick'] = loc > vis ? 'home' : loc < vis ? 'away' : 'draw';
            const pozo = p.apuestas.reduce((s, a) => s + a.monto, 0);
            const ganadores = p.apuestas.filter((a) => a.pick === gana);
            const puesto = ganadores.reduce((s, a) => s + a.monto, 0);
            if (!ganadores.length) p.apuestas.forEach((a) => pagar(ctx, a.monto, a.jid));
            else ganadores.forEach((a) => pagar(ctx, Math.floor(pozo * a.monto / puesto), a.jid));
            avisos.push(`🏁 *${p.nombre}* terminó ${loc}-${vis}. ${ganadores.length ? `${ganadores.length} ganador(es) se reparten ${dinero(pozo)}.` : 'Nadie acertó: devolví las apuestas.'}`);
        }
        ctx.db.guardarDato('polla', ctx.chat + '|' + id, { ...p, pagada: true });
        ctx.db.cambiarDato<string[], void>('pollasAbiertas', ctx.chat, [], (l) => { const i = l.indexOf(id); if (i >= 0) l.splice(i, 1); });
    }
    return avisos;
}

async function polla(ctx: Contexto): Promise<void> {
    if (!ctx.esGrupo) return ctx.responder('👥 La polla es en grupos.');
    try {
        const avisos = await liquidarPollas(ctx);
        if (avisos.length) await ctx.responder(avisos.join('\n'));
        const [a0, a1, a2] = ctx.args;
        const ligaPedida = a0 && isNaN(Number(a0)) ? liga(a0) : null;
        const l = ligaPedida ?? liga(ctx.db.dato<string>('pollaLiga', ctx.chat, 'colombia'))!;
        if (ligaPedida) ctx.db.guardarDato('pollaLiga', ctx.chat, a0!.toLowerCase());
        const ev = (await partidosDe(l[0], ctx.senal)).filter((e) => e.status.type.state === 'pre');
        const n = Number(a0);
        if (!n || ligaPedida) {
            if (!ev.length) return ctx.responder(`⚽ *${l[1]}*: no hay partidos por empezar hoy. Prueba *${P(ctx)}polla champions*.`);
            return ctx.responder(`🎰 *Polla — ${l[1]}*\n\n${ev.slice(0, 10).map((e, i) => lineaPartido(e, i)).join('\n')}\n\nApuesta: *${P(ctx)}polla [nº] local/empate/visita [monto]*\nLos que aciertan se reparten el pozo.`);
        }
        const e = ev[n - 1];
        if (!e) return ctx.responder('🔎 Ese partido no existe o ya empezó.');
        const pick = ({ local: 'home', empate: 'draw', visita: 'away', visitante: 'away' } as const)[(a1 ?? '').toLowerCase() as 'local'];
        const monto = cantidad(a2);
        if (!pick || !monto || monto < 100) return ctx.responder(`🎰 Ej: *${P(ctx)}polla ${n} local 5000* (mínimo ${dinero(100)})`);
        if (!cobrar(ctx, monto)) return ctx.responder('💸 No tienes suficiente dinero.');
        const clave = ctx.chat + '|' + e.id;
        ctx.db.cambiarDato<Polla, void>('polla', clave, { liga: l[0], fecha: fechaCol(new Date(e.date).getTime()), nombre: e.name, apuestas: [] }, (p) => { p.apuestas.push({ jid: ctx.remitente, pick, monto }); });
        ctx.db.cambiarDato<string[], void>('pollasAbiertas', ctx.chat, [], (lst) => { if (!lst.includes(e.id)) lst.push(e.id); });
        await ctx.responder(`✅ Apostaste ${dinero(monto)} a *${a1}* en ${e.name}.\nSe paga cuando alguien use *${P(ctx)}polla* después del partido.`);
    } catch { return caido(ctx, 'ESPN'); }
}

// ── #web: buscador (Bing) y lector de páginas ────────────────
const navegacion = new Map<string, { q: string; pagina: number; res: { t: string; u: string }[]; antes: string[] }>();

async function buscarWeb(q: string, pagina: number, senal: AbortSignal): Promise<{ t: string; u: string }[]> {
    const html = (await traer(`https://www.bing.com/search?setlang=es&cc=CO&q=${encodeURIComponent(q.slice(0, 120))}&first=${pagina * 10 + 1}`, senal, 3 * 1024 * 1024)).toString('utf8');
    return [...html.matchAll(/<li class="b_algo"[\s\S]*?<h2[^>]*><a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ u: m[1]!.replace(/&amp;/g, '&'), t: limpiarHtml(m[2]!) })).slice(0, 8);
}

async function web(ctx: Contexto): Promise<void> {
    const arg = ctx.args.join(' ').trim();
    const k = ctx.chat + '|' + ctx.remitente;
    const s = navegacion.get(k);
    const abrir = async (url: string) => {
        if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
        const html = (await traer(url, ctx.senal, 3 * 1024 * 1024)).toString('utf8');
        const titulo = limpiarHtml(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? url).slice(0, 120);
        const cuerpo = limpiarHtml(/<body[\s\S]*<\/body>/i.exec(html)?.[0] ?? html).slice(0, 1800);
        await ctx.responder(`🌐 *${titulo}*\n${url}\n\n${cuerpo}${cuerpo.length >= 1800 ? '…' : ''}`);
    };
    try {
        if (!arg) return ctx.responder(`🌐 Ej: *${P(ctx)}web recetas de arepas* o *${P(ctx)}web wikipedia.org*\nLuego: *${P(ctx)}web 2* (abrir), *${P(ctx)}web mas*, *${P(ctx)}web atras*.`);
        if (s && /^\d+$/.test(arg)) {
            const r = s.res[Number(arg) - 1];
            if (!r) return ctx.responder('🔎 No hay resultado con ese número.');
            return abrir(r.u);
        }
        if (s && (arg === 'mas' || arg === 'más' || arg === 'atras' || arg === 'atrás')) {
            s.pagina = Math.max(0, s.pagina + (arg.startsWith('m') ? 1 : -1));
            s.res = await buscarWeb(s.q, s.pagina, ctx.senal);
        } else if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(arg)) {
            return abrir(arg);
        } else {
            navegacion.set(k, { q: arg, pagina: 0, res: await buscarWeb(arg, 0, ctx.senal), antes: [] });
            if (navegacion.size > 2000) navegacion.delete(navegacion.keys().next().value!);
        }
        const st = navegacion.get(k)!;
        if (!st.res.length) return ctx.responder('🔎 No encontré resultados.');
        await ctx.responder(`🌐 *${st.q}* (página ${st.pagina + 1})\n\n${st.res.map((r, i) => `*${i + 1}.* ${r.t}\n   ${r.u.slice(0, 80)}`).join('\n')}\n\nAbrir: *${P(ctx)}web [nº]* · *${P(ctx)}web mas* · *${P(ctx)}web atras*`);
    } catch { return ctx.responder('😵 No pude abrir eso ahora.'); }
}

// ── #voz (texto a voz de Google Translate) ───────────────────
const VOCES: Record<string, string> = { es: 'es', espanol: 'es', español: 'es', en: 'en', ingles: 'en', inglés: 'en', pt: 'pt', portugues: 'pt', fr: 'fr', frances: 'fr', it: 'it', italiano: 'it', ja: 'ja', japones: 'ja', ko: 'ko', coreano: 'ko', de: 'de', aleman: 'de' };
async function voz(ctx: Contexto): Promise<void> {
    const [a0 = '', ...resto] = ctx.args;
    const idioma = VOCES[a0.toLowerCase()];
    const texto = ((idioma ? resto.join(' ') : ctx.args.join(' ')).trim() || ctx.citado?.texto || '').slice(0, 200);
    if (!texto) return ctx.responder(`🔊 Ej: *${P(ctx)}voz hola a todos* o *${P(ctx)}voz ingles good morning*`);
    try {
        const mp3 = await traer(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${idioma ?? 'es'}&q=${encodeURIComponent(texto)}`, ctx.senal, 2 * 1024 * 1024);
        await ctx.enviar({ audio: mp3, mimetype: 'audio/mpeg', ptt: true });
    } catch { return caido(ctx, 'La voz de Google'); }
}

export async function ejecutar(ctx: Contexto): Promise<void> {
    const arg = ctx.args.join(' ').trim();
    switch (ctx.comando) {
        case 'clima': return clima(ctx, arg);
        case 'dolar': case 'dólar': return dolar(ctx);
        case 'cripto': return cripto(ctx);
        case 'anime': return anime(ctx, arg);
        case 'letra': return letra(ctx, arg);
        case 'festivos': return festivos(ctx);
        case 'noticias': return noticias(ctx, arg);
        case 'partidos': return partidos(ctx);
        case 'tabla': return tabla(ctx);
        case 'miequipo': return miequipo(ctx);
        case 'polla': return polla(ctx);
        case 'web': return web(ctx);
        case 'voz': case 'tts': return voz(ctx);
        case 'qr': {
            const texto = arg || ctx.citado?.texto;
            if (!texto) return ctx.responder(`🔳 Ej: *${P(ctx)}qr https://ejemplo.com*`);
            try {
                const png = await traer(`https://api.qrserver.com/v1/create-qr-code/?size=512x512&margin=12&data=${encodeURIComponent(texto.slice(0, 900))}`, ctx.senal, 1024 * 1024);
                return ctx.enviar({ image: png, caption: '🔳 Escanéalo con la cámara.' });
            } catch { return caido(ctx, 'El generador de QR'); }
        }
        case 'memes': case 'meme': {
            try {
                const j = await traerJson<{ url?: string; title?: string; nsfw?: boolean }>(`https://meme-api.com/gimme/${elegir(['memesenespanol', 'MemesESP', 'Memes_Of_The_Dank'])}`, ctx.senal);
                if (!j.url || j.nsfw) throw new Error('sin meme');
                return ctx.enviar({ image: await traer(j.url, ctx.senal, 5 * 1024 * 1024), caption: `😂 ${j.title ?? ''}`.slice(0, 200) });
            } catch { return caido(ctx, 'El servicio de memes'); }
        }
    }
}
