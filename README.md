# Asuna Nexus 2.0

Bot de WhatsApp hecho de cero, pensado para muchos sub-bots con poca RAM.
Estado: fase 1 (núcleo), fase 2 (app Android *Asuna Nexus Admin*, carpeta `android/`) y fase 3 (multimedia) listas.

## Qué hay en esta fase

| Parte | Qué hace | Archivo |
|---|---|---|
| Motor de conexión | Máquina de estados por sesión, reintentos con espera creciente y al azar, cuarentena tras muchos fallos, respeta cuando WhatsApp cierra la sesión | `src/sessions/connection.ts` |
| Tejido de sesiones | Bot principal + sub-bots en un solo proceso, arranque escalonado (sin tormentas), un solo dueño por sesión aunque haya varios servidores | `src/sessions/fabric.ts` |
| Gobernador de memoria | Mide RAM, CPU y retraso; con presión baja la concurrencia, recorta cachés y frena sub-bots nuevos | `src/core/governor.ts` |
| Planificador | Prioridades P0–P4, colas con tope, tiempo máximo por tarea | `src/core/scheduler.ts` |
| Motor de mensajes | Un mensaje se responde una sola vez aunque haya varios bots en el grupo; anti-spam; orden por chat | `src/messages/engine.ts` |
| Plugins | Cada comando con ficha (versión, permisos, tiempo máximo); se carga al primer uso; si falla mucho se aparta solo | `src/plugins/` |
| Almacenamiento | SQLite (incluido en Node) en modo WAL, migraciones, paginación por cursor, copias verificadas | `src/storage/db.ts` |
| API de administración | REST `/v1` + eventos en vivo para la futura app; tokens cortos, límite de intentos, auditoría | `src/admin/` |

Comandos: los del Asuna viejo menos las secciones de Owner y admins (más de 300 nombres). Lista, límites y
lo que falta probar contra internet real: [`docs/comandos.md`](docs/comandos.md).

El servidor necesita `ffmpeg` (lo instala `deploy/instalar.sh`) y `yt-dlp` para `#play`/`#video`.

## Probar

```
npm ci
npm run check      # revisa los tipos (TypeScript estricto)
npm test           # 44 pruebas
npm run bench -- 9000   # laboratorio con sesiones FALSAS (ver docs/capacidad.md)
```

## Instalar en el servidor (Ubuntu)

```
sudo bash deploy/instalar.sh https://github.com/<usuario>/asuna-nexus.git
```

Crea el usuario `asuna` (el bot nunca corre como root), instala Node 22 verificando la firma SHA-256,
pide el número del Owner y la clave del panel, y deja el bot como servicio (`systemctl status asuna-nexus`).
Para actualizar: `sudo bash /opt/asuna-nexus/deploy/actualizar.sh` (hace copia, prueba y vuelve atrás si algo falla).

Para vincular el número principal: `POST /v1/sesiones/principal/vincular` con `{"numero": "57300…"}` (ver `docs/api.md`).

## App Android (Asuna Nexus Admin)

Kotlin + Jetpack Compose, APK final de ~1,9 MB (R8 + recursos recortados), Android 8 o más nuevo.
Pestañas: Inicio (estado en vivo), Usuarios, Subbots, Servidores, Admin.
Seguridad: solo HTTPS, huella para entrar, token de acceso de 15 min en memoria, token de renovación cifrado con
el Keystore y rotado en cada uso, revocación remota de dispositivos, bloqueo a los 5 min sin uso, sin capturas de pantalla.

```
cd android && ./gradlew assembleRelease      # APK en app/build/outputs/apk/release/
```

La app necesita que el panel esté en HTTPS: usa `deploy/Caddyfile` (Caddy saca el certificado solo).
Para firmar la versión final con tu propia llave: variables `NEXUS_FIRMA_ARCHIVO`, `NEXUS_FIRMA_CLAVE`, `NEXUS_FIRMA_ALIAS`.

## Documentos

- `docs/arquitectura.md` — cómo está armado y por qué.
- `docs/adr/` — decisiones de diseño.
- `docs/capacidad.md` — qué se midió de verdad y qué falta medir.
- `docs/api.md` — rutas de la API.
- `docs/sbom.cdx.json` — inventario de dependencias (CycloneDX).
