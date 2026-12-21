# Asuna Nexus · Cliente Android 0.17

Rama local `piloto-cliente`, basada en `652e027`. La aplicación de administración permanece en `android/`. Esta versión es para evaluación técnica. No distribuir la APK de prueba ni introducir datos reales antes de verificar el dominio y el servidor.

## Preparar el piloto

1. Confirmar quién controla asunabot.com, el certificado, la versión del VPS y la rama en ejecución. El dominio procede de deploy/Caddyfile. Si cambia, actualizar también Main.java, la política CSP de app.html y el enlace de api.ts. Usar un entorno aislado y dos números autorizados. No conectar una segunda copia de las sesiones de producción.
2. Con Node 24, ejecutar `npm ci`, `npm run check` y `npm test` desde la raíz. Revisar la configuración existente en src/config.ts. Configurar CLAVE_CLIENTE en el entorno privado del servicio con al menos 32 bytes aleatorios codificados en hexadecimal. Conservarla en un gestor de secretos. Su pérdida invalida la comprobación de PIN. Sin ella la API queda apagada y los nuevos subbots no podrán completar la activación.
3. Revisar y validar deploy/Caddyfile antes de recargar Caddy. Solo el proxy HTTPS debe alcanzar la API de cliente en 127.0.0.1 puerto 8788. El proxy de administración sigue en 8787. No registrar cabeceras de autenticación ni cuerpos. El cliente recuerda por defecto un dispositivo durante 30 días mediante una cookie HTTPS HttpOnly. Un nuevo inicio de sesión sustituye el dispositivo recordado. Cerrar sesión requiere conexión y revoca el acceso. En teléfonos compartidos desmarcar la opción para usar la sesión en memoria de una hora. No se guarda el PIN ni el código de registro.
4. Compilar con JDK 17, Android SDK plataforma 35 y Build Tools 35.0.0. Configurar ANDROID_HOME, KEYSTORE externo con un solo alias y KS_PASS desde el gestor de secretos. Ejecutar `cliente/compilar.sh`. También se incluye proyecto Gradle independiente para Android Studio con Gradle 8.9. La compilación comprobada usa el script y una clave temporal. Verificar el certificado oficial con apksigner antes de autorizar la distribución.
5. En el piloto instalar manualmente la compilación validada en Android real. Verificar Play Protect y detenerse si Android la bloquea. Probar #code, #serbot, #subbot, fallo de privado, coincidencia de número, envío de OTP, reenvío, activación, grupos cruzados, imágenes, reinicio y desvinculación. Confirmar que no se exponen secretos en grupos ni registros. El propietario de otro número debe enviar el comando personalmente al principal.
6. Tras validar el piloto, instala el APK oficial de cliente con el procedimiento siguiente.

## Entrega de Asuna.apk

Usa el paquete `app.asunanexus.cliente`. En el equipo de compilación, comprueba el identificador con `aapt dump badging Asuna.apk` y la firma con `apksigner verify --print-certs Asuna.apk`. Compara el certificado con el oficial y conserva el SHA-256 del archivo validado. No distribuyas la aplicación de administración.

En el VPS con el piloto ya instalado y la clave de cliente configurada, ejecuta desde la raíz de esta revisión:

```bash
sudo bash deploy/habilitar-apk.sh /ruta/Asuna.apk SHA256_OFICIAL
```

Sustituye el último argumento por los 64 dígitos hexadecimales en minúsculas del APK validado en el equipo de compilación. El script comprueba el resumen, instala una copia legible por el servicio y respalda el entorno antes de ajustar `APK_CLIENTE`, `SHA256_CLIENTE` y `PILOTO_VALIDADO=si`. Reinicia Asuna Nexus y comprueba el contenido en el puerto local 8788 y en HTTPS. Si falla la carga local restaura el entorno anterior. Si falla solo la comprobación pública, conserva el envío privado y avisa para revisar HTTPS. El script no cambia la versión del código instalada.

Al confirmar WhatsApp la vinculación y verificar el número, el principal envía Asuna.apk por privado al titular. Pedir el código no dispara el envío. Una sola instancia procesa los envíos en serie y revisa los pendientes cada 30 segundos con el principal conectado. Si falta el APK verificado, la descarga devuelve HTTP 503 y el panel registra un incidente `cliente.apk`. El titular recibe un aviso con la activación web. Si falla el envío del documento, el aviso incluye también el enlace al APK disponible. Se permiten tres intentos por canal separados por diez minutos. El aviso web no consume intentos del documento. Al restaurar el archivo se procesan las cuentas aún pendientes con intentos disponibles. Las cuentas activas quedan fuera.

Comprueba con un número de prueba que tras vincularlo llega el documento por privado y que tras activar la cuenta no vuelve a llegar. Un envío aceptado por WhatsApp no garantiza recepción en el dispositivo. La cola persiste en SQLite. Si el servicio cae entre el envío y el registro del resultado, podría repetirse.

## Operación y reversión

La migración 6 conserva las sesiones preexistentes en subbots_previos. Los subbots nuevos arrancan bloqueados. Detener desde el panel suspende mensajes y automatizaciones manteniendo la conexión para poder reactivarlos. Reiniciar reconecta WhatsApp. Antienlaces y antispam ignoran mensajes, sin expulsar participantes ni borrar mensajes. Las categorías seleccionadas siguen sujetas a restricciones del administrador.

Antes de actualizar, pausar el actualizador automático y guardar la revisión anterior, configuración, secretos y una copia consistente y recuperable del directorio de datos completo, incluidas las sesiones. Ensayar la restauración fuera de producción. El script deploy/actualizar.sh hace reset a origin/main, que puede diferir de la rama revisada. Evitar ejecutarlo para instalar este piloto. No ejecutar deploy/instalar.sh sobre una instalación existente. Si falla, detener el servicio, preservar los datos nuevos por separado, restaurar conjuntamente versión, datos y configuración previos y verificar el principal antes de reanudar. Una versión anterior desconoce el bloqueo de pendientes.

## Actualizar el piloto 0.17 que ya está en funcionamiento

Para el servidor con revisión `86c267b`, servicio `asuna-nexus` activo y actualizador de main pausado, el script `deploy/actualizar-entrega.sh` instala la revisión `6c75ac5`. Guarda una copia privada de los datos con el bot detenido, arranca el servicio y comprueba los dos puertos locales. Si el arranque falla, restaura el código previo sin sobrescribir los datos actuales.

Ejecuta en el VPS con el archivo firmado y la suma verificada tal como se describe arriba:

```bash
sudo bash actualizar-entrega.sh /ruta/Asuna.apk SHA256_OFICIAL
```

Sin argumentos se mantiene la configuración actual del APK. Si no hay documento validado, solo se ofrecerá activación web. Para habilitarlo después, vuelve a ejecutar el mismo script con los dos argumentos. Comprueba la versión en `https://asunabot.com/v1/salud` y finaliza una vinculación de prueba para comprobar el privado.
