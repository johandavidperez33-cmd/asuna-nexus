# Arquitectura

Monolito modular: un proceso Node.js maneja el bot principal y todos los sub-bots. Los módulos son
responsabilidades, no procesos aparte. Se separará algo en otro proceso solo si una medición lo justifica.

```
WhatsApp ── Baileys (1 socket por sesión) ── Tejido de sesiones ── Motor de mensajes ── Planificador ── Plugins
                                                  │                                        ▲
                                    Arriendos (SQLite) ◄── Almacén                Gobernador de memoria
                                                                                       │
                                                       API de administración ◄─────────┘ (resumen, alertas)
```

## Nombres del documento original → código

| Directiva | Dónde está |
|---|---|
| Nexus Core | `src/nexus.ts` |
| Connection Engine | `src/sessions/connection.ts` |
| Session Fabric / Cluster Manager | `src/sessions/fabric.ts` (arriendos en SQLite) |
| Memory Governor / Resource Orchestrator | `src/core/governor.ts` + `Nexus.#aplicarPerfil` |
| Event Router / Message Engine | `src/messages/engine.ts` |
| Plugin Runtime | `src/plugins/runtime.ts` |
| Recovery Engine | estados `cuarentena`, circuit breaker, systemd `Restart=on-failure`, apagado ordenado |
| Security Engine | `src/admin/auth.ts`, redacción de logs, systemd endurecido, usuario sin privilegios |
| Storage Engine | `src/storage/db.ts` |
| Telemetry Engine | `GET /v1/resumen`, eventos SSE |
| Administration Gateway | `src/admin/gateway.ts` |
| Update Manager | `deploy/actualizar.sh` (copia → prueba → reinicio → verificación → vuelta atrás) |
| Media Engine | `src/media/` (ffmpeg/yt-dlp con límites, cola propia, deduplicación, validación por firma) |

## Decisiones que ahorran RAM

- Sin historial completo de chats ni lista de contactos en memoria (`syncFullHistory: false`, sin "store").
- Cachés con tope y caducidad (`CacheLRU`). Metadatos de grupos compartidos entre todas las sesiones.
- Plugins cargados al primer uso.
- Contadores de mensajes escritos en lote cada minuto, no una escritura por mensaje.
- Ante presión: la concurrencia baja a la mitad (alta) o a un cuarto (crítica), se descartan tareas P3/P4,
  se recortan cachés y se pausan los arranques de sesiones. Las conexiones abiertas no se tocan.
- No se fuerza el recolector de basura ni se reinicia el proceso cada X horas.

## Varios servidores

Cada sesión tiene un **arriendo** (`arriendos` en SQLite) con su nodo dueño. Un nodo solo abre una sesión si toma el
arriendo; si lo pierde, la cierra. Cada nodo renueva **un solo latido** (tabla `nodos`) cada 15 s, no una fila por sesión.
Si un nodo deja de latir 45 s, los demás recogen sus sesiones.

- **Varios procesos en un servidor**: `deploy/asuna-nexus-trabajador@.service` (`NEXUS_ROL=trabajador`). Las órdenes entre
  procesos (apagar, borrar, sincronizar) van por la tabla `ordenes`. El principal y las APIs viven solo en el proceso `completo`.
- **Varios servidores**: SQLite no se comparte por red. Hay que mover la base a un servicio compartido (PostgreSQL, ver
  ADR 0003) o partir los sub-bots en instalaciones separadas, cada una con su base.
- Las partidas de juegos viven en memoria de cada proceso: dos bots del mismo grupo en procesos distintos no las comparten.

## Límites conocidos (honestos)

- Las credenciales de las sesiones (archivos `sesiones/*.db` de Baileys) **no están cifradas** dentro del archivo:
  se protegen con permisos `0700`, usuario dedicado y `ProtectHome/ProtectSystem` de systemd. Cifrado del disco
  del VPS recomendado.
- Los plugins son código propio y confiable: corren en el mismo proceso (no hay aislamiento para código de terceros).
- Baileys es una integración NO oficial de WhatsApp: puede romperse con cambios de WhatsApp y los números pueden
  ser restringidos. La API oficial (WhatsApp Business Cloud API) no permite sub-bots en números personales, por eso
  no sirve para este caso (ADR 0002).
