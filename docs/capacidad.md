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

## NO medido todavía

- **RAM por sesión real de Baileys.** Este entorno no puede conectarse a WhatsApp (red bloqueada). Hay que
  medirlo en el VPS con sesiones reales autorizadas: `GET /v1/resumen` con 10, 50 y 100 sub-bots.
- Pruebas largas (24 h, 72 h, 7 días): no se han corrido. No se declaran superadas.
- Comparación con el bot anterior: no es posible, el bot anterior fue borrado.

## Fórmula para planear un VPS

RAM total = sistema (~300 MB) + núcleo (~130 MB) + N × RAM_por_sesión_Baileys + cachés (≤ ~50 MB) + margen 25 %.
Con la medición real de RAM_por_sesión se llenará la tabla por tamaño de VPS (4, 8, 16, 32 GB…).
