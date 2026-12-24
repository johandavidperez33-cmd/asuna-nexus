# Capacidad: lo medido y lo que falta

## Medido (20 dic 2026, contenedor de 4 núcleos / 16 GB, Node 22.23)

Laboratorio `npm run bench -- N` con **sockets falsos** (sin WhatsApp). Mide solo el núcleo de Nexus.

| Sesiones | Arranque | Heap del núcleo por sesión | Heap tras 20.000 mensajes | RSS proceso | 10.000 comandos |
|---:|---:|---:|---:|---:|---:|
| 1.000 | 0,09 s | 1,7 KB | 16,7 MB | 173 MB | 0,71 s |
| 5.000 | 4,0 s | 1,6 KB | 23,8 MB | 180 MB | 0,77 s |
| 9.000 | 8,1 s | 1,6 KB | 30,7 MB | 187 MB | 0,72 s |

El arranque respeta el límite (aquí 1.000/s; en producción el valor por defecto es 3/s).
Conclusión: el núcleo **no** es el cuello de botella; el gasto real lo pone cada socket de Baileys.

### Carga por escalones (EVOLUTION OMEGA, mismo contenedor)

Una sola corrida seguida (`npm run bench -- 100 500 1000 3000 6000 9000`). Cada escalón: 20.000 mensajes
de golpe (10.000 comandos `#balance`). La latencia es desde que llega el mensaje hasta que termina el
comando, **incluye la espera en la cola** de esa ráfaga y la escritura en disco para no repetir comandos.

| Sesiones | Arranque | 20.000 mensajes | CPU usada | Latencia p50 | p95 | p99 | Errores |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 0,05 s | 1,4 s | 1,3 s | 85 ms | 145 ms | 158 ms | 0 |
| 500 | 0,08 s | 1,5 s | 1,4 s | 84 ms | 113 ms | 125 ms | 0 |
| 1.000 | 0,13 s | 1,2 s | 1,2 s | 47 ms | 79 ms | 86 ms | 0 |
| 3.000 | 2,1 s | 1,1 s | 1,0 s | 49 ms | 82 ms | 88 ms | 0 |
| 6.000 | 5,0 s | 1,3 s | 1,3 s | 53 ms | 82 ms | 86 ms | 0 |
| 9.000 | 8,1 s | 1,0 s | 1,0 s | 59 ms | 90 ms | 95 ms | 0 |

Los primeros escalones salen más lentos porque el motor de JavaScript todavía no había optimizado el código.
En la corrida seguida el heap por sesión sale ruidoso (incluso negativo), por eso la RAM por sesión se mide
en corridas sueltas: 1.000 → 1,7 KB (RSS 171 MB), 9.000 → 1,6 KB (RSS 195 MB).

### 100.000 usuarios distintos (21 dic 2026, mismo contenedor)

`USUARIOS=100000 MSJ=200000 npm run bench -- 1000`: 1.000 sesiones falsas, 200.000 mensajes de 100.000 usuarios
distintos (100.000 comandos `#balance`, cada usuario nuevo se crea en la base).

| Sesiones | Usuarios | Mensajes | Tiempo | CPU | p50 | p95 | p99 | Errores | Heap | RSS |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1.000 | 100.000 | 200.000 | 23,1 s | 22,3 s | 115 ms | 213 ms | 233 ms | 0 | 49,6 MB | 222 MB |

Unos 8.700 mensajes por segundo en un núcleo, solo el núcleo de Nexus. No incluye WhatsApp real, descargas
ni IA: eso depende del VPS y de los límites de WhatsApp, y sigue sin medirse.

### Estabilidad con cortes (21 dic 2026, mismo contenedor)

`node --expose-gc bench/estabilidad.ts 300 360`: 300 sesiones falsas durante 6 minutos. Cada 200 ms se cortan 5
conexiones (códigos 408, 428, 515, 503 y sin código) y llegan 200 mensajes; un tercio llega con número oculto (LID).

| Duración | Cortes | Mensajes | Errores | Sesiones al final | Recuperación | Heap inicio | Heap final |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 6 min | 7.980 | 313.653 | 0 | 301/301 abiertas | 1,0 s | 10,8 MB | 32,8 MB |

El heap sube hasta que se llenan las cachés con tope (mensajes vistos, LID) y no sigue creciendo.
Con WhatsApp real no está medido.

### Escala hasta 120.000 (21 dic 2026, VPS de 2 núcleos / 8 GB, Node 22.24)

`bench/escala.ts uno N`: **sockets falsos** en un proceso, sin WhatsApp ni red y sin límite de arranque.
"Recuperación" = volver a abrir todas después de cortarlas a la vez.

| Sesiones | Arranque | Recuperación | RSS | Abiertas al final |
|---:|---:|---:|---:|---:|
| 10.000 | 1,3 s | 2,1 s | 228 MB | todas |
| 30.000 | 3,4 s | 3,1 s | 340 MB | todas |
| 60.000 | 7,1 s | 5,6 s | 606 MB | todas |
| 120.000 | 16,1 s | 13,3 s | 1.046 MB | todas |

Con 120.000: 20.000 mensajes en 2,2 s, p50 22 ms, p95 47 ms, p99 52 ms, 0 errores; latido 3 ms; apagado 0,6 s;
3 KB de heap por sesión. Antes de estos cambios: arranque 46,6 s, pausas de 5,1 s cada 30 s y apagado 6,4 s.

`bench/escala.ts nodos 120000 4`: 4 procesos con la misma base. Se mató de golpe uno con 40.001 sesiones: las otras
80.000 siguieron abiertas y las caídas volvieron en 51 s. 0 duplicadas, 0 errores, base íntegra, ~400-460 MB por proceso.

### Sockets reales de Baileys contra un servidor local (21 dic 2026)

`bench/baileys-local.ts 200 5`: 200 sockets reales, **sin iniciar sesión**, abiertos y cerrados 5 veces. Heap: ~0,35 MB por
socket (antes ~1,12 MB). RSS: ~1,3 MB por socket, incluyendo el servidor local. Al cerrar, el heap vuelve a la base
(33,6 → 28,1 MB) y los descriptores a 23 en las 5 rondas: sin fuga. Una sesión con chats y claves gastará más.

### Revisión del 22 dic 2026 (VPS de 2 núcleos / 8 GB, sockets falsos)

| Prueba | Antes | Después |
|---|---:|---:|
| 100.000 sesiones: arranque / recuperación | 16,4 s / 11,9 s | 13,9 s / 10,4 s |
| 100.000 sesiones: latencia p99, errores | 75 ms, 0 | 72 ms, 0 |
| Un sub-bot manda 2.500 comandos: otros 50 atendidos | 0 de 50 | 50 de 50 (máx. 152 ms) |
| Borrar un sub-bot con 100.000 en la carpeta (bloqueo) | 214 ms | 0,1 ms |

Las diferencias de la primera y segunda fila son de una sola corrida: pueden ser ruido.
`bench/escala.ts nodos 40000 4`: se mató un proceso con 13.335 sesiones; 26.666 siguieron abiertas y las demás volvieron en 54 s,
0 duplicadas, base íntegra. Con WhatsApp real (10 sub-bots, muestra de 45 s): ~10 % de un núcleo y 152 MB de RAM propia.

### Baileys 7.3.0 con sesión iniciada contra un servidor local (23 dic 2026, Node 22.24)

Sockets **reales** con cifrado real y sesión iniciada, conectados a un servidor de prueba local (**no** es WhatsApp).

| Prueba | 7.2.4 | 7.3.0 |
|---|---:|---:|
| 8 min con 18 cortes: `#ping` enviados / respondidos | 3.867 / 3.867 | 3.860 / 3.860 |
| Latencia p50 / p95 / p99 | 23 / 33 / 40 ms | 22 / 31 / 36 ms |
| RSS al empezar / al terminar esos 8 min | 221 / 227 MB | 203 / 208 MB |
| 60 sub-bots: RSS por sesión recién vinculada | 2,4 MB | 2,7 MB |
| 60 sub-bots cortados a la vez: tiempo hasta volver todos | 3,0 s | 3,0 s |

Son sesiones casi sin chats: con cuentas reales la RAM por sesión será mayor.

## NO medido todavía

- **100.000 sub-bots reales.** Lo de arriba es simulado: no prueba red, cifrado, memoria con sesión iniciada ni límites de WhatsApp.
- Varios servidores: los procesos comparten SQLite solo dentro de una misma máquina.
- **RAM por sesión real de Baileys.** Este entorno no puede conectarse a WhatsApp (red bloqueada). Hay que
  medirlo en el VPS con sesiones reales autorizadas: `GET /v1/resumen` con 10, 50 y 100 sub-bots.
- Pruebas largas (24 h, 72 h, 7 días): no se han corrido. No se declaran superadas.
- Comparación con el bot anterior: no es posible, el bot anterior fue borrado.

## Fórmula para planear un VPS

RAM total = sistema (~300 MB) + núcleo (~130 MB) + N × RAM_por_sesión_Baileys + cachés (≤ ~50 MB) + margen 25 %.
Con la medición real de RAM_por_sesión se llenará la tabla por tamaño de VPS (4, 8, 16, 32 GB…).
