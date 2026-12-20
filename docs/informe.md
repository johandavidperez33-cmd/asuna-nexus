# Informe EVOLUTION OMEGA (20 dic 2026)

Evolución de Asuna Nexus 2.0 sin reconstruirlo. Todo lo de aquí está en el repositorio; **nada se instaló en el servidor**.

## Qué se agregó

| Área | Cambio | Dónde |
|---|---|---|
| Vault | Credenciales de WhatsApp cifradas en disco (AES-256-GCM, llave distinta por sesión vía HKDF) | `src/sessions/boveda.ts` |
| Pulse / Turbo | Latencia de comandos p50/p95/p99 (anillo fijo de 2.048 muestras, no crece) | `src/core/latencias.ts`, `src/messages/engine.ts` |
| Zero | Pausas del recolector de basura (veces y ms) en cada medición | `src/core/governor.ts` |
| Pulse | Historial de incidentes en la base (presión, sesiones caídas para siempre, comandos problemáticos, copias); 30 días | `src/storage/db.ts` (migración v3), `src/nexus.ts` |
| Phoenix | Un comando ya atendido no se repite si WhatsApp lo reentrega tras un reinicio (6 h en disco) | `procesados` en `src/storage/db.ts` |
| Phoenix | Copias verificadas e **incrementales** de sesiones, en caliente, desde la app o la consola | `src/storage/copias.ts`, `herramientas/copia.ts`, `docs/restaurar.md` |
| Neural (reglas, sin IA) | Aviso de comando lento (>5 s promedio) o que falla mucho (>20 %), una vez por hora | `#vigilarPlugins` en `src/nexus.ts` |
| Control | API: incidentes, grupos (apagar/encender el bot por grupo), copias | `src/admin/gateway.ts`, `docs/api.md` |
| Control | App: tarjetas Incidentes, Grupos y Copias; alertas en vivo de incidentes | `android/.../Estado.kt`, `Pantallas.kt` |

## Antes y después (mismo contenedor: 4 núcleos, 16 GB, Node 22.23, sockets falsos)

| Medida | Antes | Después | Nota |
|---|---:|---:|---|
| Heap del núcleo por sesión (9.000) | 1,6 KB | 1,6 KB | sin cambio |
| RSS con 9.000 sesiones | 187 MB | 195 MB | +8 MB: anillo de latencias, observador de GC, más consultas preparadas |
| 10.000 comandos en ráfaga | ~0,72 s | ~0,95–1,0 s | más lento: ahora cada comando se anota en disco para no repetirse tras un reinicio |
| CPU para 20.000 mensajes | no medido | ~1,0 s | |
| Latencia de comando con 9.000 sesiones (ráfaga) | no medido | p50 52–59 ms · p95 82–90 · p99 86–95 | incluye espera en la cola |
| Núcleo en reposo con 1 sesión Baileys real reintentando | 129 MB | no vuelto a medir | dentro del objetivo 80–150 MB |

Escalones completos (100 → 9.000) en `docs/capacidad.md`.

**Precio pagado a propósito:** ~30 % más tiempo por comando en ráfaga a cambio de no pagar dos veces un `#daily`
(o repetir una compra) cuando WhatsApp reentrega mensajes después de un corte.

## Pruebas

- `npm run check`: limpio. `npm test`: 52 pruebas, 0 fallas.
- Android: compila (APK 1,9 MB), lint 0 errores, prueba de contrato contra la API 2/2.

## Lo que NO se hizo o NO se midió (no se inventa)

- **RAM por sesión real de WhatsApp**: sigue sin medirse (aquí WhatsApp está bloqueado). Es el dato que decide cuántos sub-bots aguanta el VPS.
- Pruebas largas (24 h, 72 h, 7 días): no corridas.
- Multi-servidor (Cluster): el código ya evita que dos nodos tomen la misma sesión (arriendos), pero **no hay
  reparto ni migración automática** entre VPS. No se ha probado con dos servidores reales.
- Copia fuera del servidor: no automatizada. Simulacro de restauración en el VPS: no hecho.
- Actualización segura de la app (auto-update): no hecha.
- Comparación con el bot viejo: imposible, fue borrado.
- La app no se ha visto en un teléfono real (no hay emulador aquí).

## Para recuperar el servidor

Ver `docs/restaurar.md` (paso a paso).
