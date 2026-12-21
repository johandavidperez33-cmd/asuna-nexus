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

## NO medido todavía

- **RAM por sesión real de Baileys.** Este entorno no puede conectarse a WhatsApp (red bloqueada). Hay que
  medirlo en el VPS con sesiones reales autorizadas: `GET /v1/resumen` con 10, 50 y 100 sub-bots.
- Pruebas largas (24 h, 72 h, 7 días): no se han corrido. No se declaran superadas.
- Comparación con el bot anterior: no es posible, el bot anterior fue borrado.

## Fórmula para planear un VPS

RAM total = sistema (~300 MB) + núcleo (~130 MB) + N × RAM_por_sesión_Baileys + cachés (≤ ~50 MB) + margen 25 %.
Con la medición real de RAM_por_sesión se llenará la tabla por tamaño de VPS (4, 8, 16, 32 GB…).
