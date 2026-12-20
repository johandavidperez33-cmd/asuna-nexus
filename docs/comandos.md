# Comandos de Asuna Nexus

Se agregaron los comandos del Asuna viejo **menos** las secciones de Owner y de admins.
Los de AsunaChat (`#asunachat`, `#app`, `#miapp`) no se agregaron porque AsunaChat se borró.
`#menu` muestra la lista completa por categorías; `#menu [categoría]` la abre.

## Qué falta o funciona distinto

| Comando | Estado |
|---|---|
| Comandos +18 (`#verdad18`, GIF +18…) | Apagados hasta que un grupo los active: `#18on` es de admins y no se agregó. |
| `#canjear` | Necesita códigos de `#crearcodigo` (Owner), que no se agregó. |
| `#reglas` | Solo muestra; ponerlas es de admins. |
| `#picoyplaca` | No disponible: las reglas cambian seguido y no hay una fuente fiable. |
| `#captura`, `#nav` | Necesitan un navegador en el servidor; avisan que no está. |
| `#togif` | Stickers quietos sí; animados no (ffmpeg no lee WebP animado). |
| `#ss` | WhatsApp no deja sonido dentro de un sticker: manda el sticker y luego el audio. |
| `#recordar` | Los recordatorios viven en memoria: se pierden si el bot se reinicia. |
| `#guardaraudio` | Se activa hasta 1 minuto después de guardarlo. |
| `#cumple` | El regalo se reclama escribiendo `#cumple` ese día; no hay saludo automático. |
| `#secuestrar` | Solo borra mensajes si el bot es admin del grupo. |
| `#husbando` | Sin imagen. |
| `#ia`, `#resumen`, `#roast`, `#historia` | Necesitan `ANTHROPIC_API_KEY` en `/etc/asuna-nexus/env`. |

## Probado y sin probar

Las pruebas automáticas (`npm test`) cubren economía, casino, juegos, Pokémon, DBZ, waifus,
interacciones, social, utilidades sin internet, stickers de texto (con ffmpeg real), PDF,
calculadora, recordatorios, `#sub`, y — con internet simulado — IA, `#resumen`, clima, dólar,
partidos, `#polla` y `#web`.

**No probado contra el servicio real** (desde el entorno de desarrollo no hay internet hacia ellos):
purrbot (GIF, waifus), Claude, Google Translate y su voz, Open-Meteo, open.er-api, CoinGecko,
Jikan (anime), lyrics.ovh, Nager.Date (festivos), Google Noticias, ESPN, Bing (web, imágenes,
stickers), tikwm (TikTok), MediaFire, Spotify oEmbed, pollinations (`#imaginar`), qrserver (`#qr`),
meme-api (`#memes`), emojik (`#emojimix`) y yt-dlp con TikTok/Instagram/Facebook/X.
Si alguno cambia o se cae, el comando responde "no respondió" sin tumbar nada.
