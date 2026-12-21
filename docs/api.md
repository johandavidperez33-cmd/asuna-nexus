# API de administración (v1)

Escucha en `127.0.0.1:8787` por defecto. Para la app Android se publica detrás de HTTPS (Caddy/Nginx con TLS).
Todas las rutas salvo `/v1/salud`, `/v1/listo` y `POST /v1/sesion` piden `Authorization: Bearer <token>`.

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/v1/salud` | Vivo (sin token) |
| GET | `/`, `/vincular` | Página para vincular un número (sin token) |
| POST | `/cliente/vincular` | API de esa página, en el puerto de clientes: `{accion: numero\|crear\|estado\|otro, numero, ticket}`. `numero` da el código directo; si ese número ya tuvo bot, `crear` lo confirma con el mensaje `#vincular 123456` |
| GET | `/v1/listo` | Listo para atender (sin token) |
| POST | `/v1/sesion` | `{clave}` → `{token, vence}` (5 intentos/min por IP) |
| POST | `/v1/sesion/revocar` | Invalida todos los tokens emitidos |
| GET | `/v1/resumen` | Panel: usuarios, sesiones, RAM, CPU, colas, mensajes |
| GET | `/v1/eventos` | SSE: `resumen` cada 5 s, `sesion` (cambios de estado), `alerta`, `incidente` |
| GET/PUT | `/v1/recursos` | Ver / cambiar perfil: `ahorro`, `equilibrado`, `alto`, `adaptativo` |
| GET | `/v1/sesiones?cursor&limite&estado&tipo` | Lista paginada (números tapados) |
| POST | `/v1/sesiones/{id}/reiniciar` · `/detener` | Acciones individuales |
| POST | `/v1/sesiones/{id}/vincular` | `{numero}` → `{codigo}` (por ejemplo `principal`) |
| DELETE | `/v1/sesiones/{id}` | Borra la sesión y sus credenciales. Exige `X-Confirmar: borrar` |
| POST | `/v1/subbots` | `{numero}` → `{codigo, sesionId}` (409 si no hay capacidad) |
| GET | `/v1/usuarios?cursor&limite&buscar` | Lista paginada |
| PATCH | `/v1/usuarios/{jid}` | `{rol?, activo?}` |
| GET | `/v1/owners` | Owners fijos (del servidor) y elegidos en la app |
| PUT / DELETE | `/v1/owners/{numero o jid}` | Dar / quitar Owner. Cabecera `X-Confirmar: dar` / `quitar` |
| GET | `/v1/plugins` · POST `/v1/plugins/{id}` | Métricas / `{activo}` |
| GET | `/v1/auditoria?limite` | Últimas acciones |
| POST | `/v1/sesion` con `{clave, dispositivo}` | Además entrega `renovacion` (30 días) para la app |
| POST | `/v1/sesion/renovar` | `{renovacion}` → token nuevo + `renovacion` nueva (la vieja deja de servir) |
| GET / DELETE | `/v1/dispositivos` · `/v1/dispositivos/{id}` | Ver / revocar teléfonos con acceso |
| GET | `/v1/incidentes?limite` | Historial: presión de RAM, sesiones caídas para siempre, comandos lentos o con fallas, copias |
| GET | `/v1/grupos?cursor&limite` | Grupos donde se ha usado el bot |
| PATCH | `/v1/grupos/{jid}` | `{activo}`: apagado = el bot no responde ahí (salvo al Owner). `{proteccion: {links, spam, imagenes, videos, stickers, audios, documentos, contactos, expulsar}}`: qué se prohíbe (borra y advierte) |
| GET / POST | `/v1/copias` | Ver copias / hacer una ahora (prioridad baja; verificada) |

Los POST aceptan `Idempotency-Key`: si el celular reenvía la misma petición, se devuelve la misma respuesta sin repetir la acción.
