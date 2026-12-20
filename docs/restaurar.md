# Copias y restauración

## Hacer una copia

- Desde la app: **Admin → Copias → Hacer copia**. O en el servidor: `sudo -u asuna node herramientas/copia.ts /var/lib/asuna-nexus`.
- Se puede hacer con el bot encendido: usa la copia en caliente de SQLite y revisa cada archivo (`integrity_check`).
- Copia `nexus.db` siempre, y de `sesiones/` **solo las que cambiaron** desde la última copia (incremental).
- Queda en `<datos>/copias/AAAAMMDD-HHMMSS/`. Se guardan 14 días.
- Las credenciales de WhatsApp siguen cifradas dentro de la copia. Sin `NEXUS_CLAVE_BOVEDA` no sirven:
  **guarde esa clave aparte** (por ejemplo en un gestor de contraseñas), no junto a las copias.

## Restaurar (servidor caído o datos dañados)

Hágalo en este orden:

1. Apague el bot: `sudo systemctl stop asuna-nexus`.
2. Mueva los datos dañados a un lado (no los borre): `sudo mv /var/lib/asuna-nexus /var/lib/asuna-nexus.danado`.
3. Cree la carpeta otra vez: `sudo install -d -o asuna -g asuna -m 700 /var/lib/asuna-nexus/sesiones`.
4. Copie la base de la copia más nueva: `sudo cp <copia>/nexus.db /var/lib/asuna-nexus/`.
5. Las sesiones: como las copias son incrementales, recorra las carpetas **de la más vieja a la más nueva**
   y copie `sesiones/*.db` encima. Así cada sesión queda con su última versión:
   `for d in $(ls -d /var/lib/asuna-nexus.danado/copias/2* | sort); do sudo cp $d/sesiones/*.db /var/lib/asuna-nexus/sesiones/ 2>/dev/null; done`
6. Arregle los dueños: `sudo chown -R asuna:asuna /var/lib/asuna-nexus`.
7. Verifique que `NEXUS_CLAVE_BOVEDA` en `/etc/asuna-nexus/env` es la misma de antes.
8. Encienda: `sudo systemctl start asuna-nexus` y mire `journalctl -u asuna-nexus -f`.

## Qué pasa al volver

- Las sesiones se reconectan de a pocas (no todas a la vez).
- Los comandos que WhatsApp reentregue y que ya se habían atendido (últimas 6 h) **no se repiten**.
- Una sesión que WhatsApp cerró mientras tanto queda en `cerrada_sesion` y aparece en Incidentes: hay que vincularla otra vez.

## Lo que esta copia NO cubre

- Copia fuera del servidor: si el disco se pierde, se pierden las copias. Copie `copias/` a otro lugar
  (otro VPS o almacenamiento externo). Eso todavía no está automatizado.
- No se ha hecho un simulacro real de restauración en el VPS. El código de copia sí está probado (`test/omega.test.ts`).
