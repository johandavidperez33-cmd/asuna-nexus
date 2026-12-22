# Asuna Nexus — reglas para Claude Code

- Habla con el Owner en español sencillo y con pocas palabras. No es programador.
- Antes de decir que algo funciona: `npm run check` y `npm test` en verde. Nunca borres ni debilites pruebas para pasar.
- Cambios pequeños. No agregues dependencias sin preguntar (hoy solo `baileys`, `pino` y `sharp`).
- Nada de claves en el código: van en `/etc/asuna-nexus/env` del servidor (ver `.env.example`).
- Comandos nuevos: `src/plugins/builtin/<nombre>.ts` + su ficha en `src/plugins/index.ts` + pruebas en `test/`.
- Mensajes del bot: emojis, *negrita* con un asterisco, dinero como `$${n.toLocaleString('es-CO')}`, Owner = ∞.
- No inventes mediciones: lo no medido se marca como pendiente en `docs/capacidad.md`.
- Trabaja en una rama y abre un pull request hacia `main`. No te conectes al servidor.
