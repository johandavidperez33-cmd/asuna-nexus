#!/usr/bin/env bash
# Para un cliente oficial ya firmado y probado. No instala ni cambia la rama del bot.
set -euo pipefail
umask 077
if [[ $# != 2 || ${1##*/} != Asuna.apk || ! $2 =~ ^[a-f0-9]{64}$ ]]; then
    echo "Uso: sudo bash deploy/habilitar-apk.sh /ruta/Asuna.apk SHA256_OFICIAL" >&2
    exit 2
fi
config=/etc/asuna-nexus
env=$config/env
destino=$config/cliente/$2.apk
exec 9>/run/asuna-piloto.lock
flock -n 9
systemctl is-active --quiet asuna-nexus
grep -Eq '^CLAVE_CLIENTE=.{32,}' "$env" || { echo "Falta CLAVE_CLIENTE" >&2; exit 1; }
test -s "$1"
tmp=$(mktemp -d "$config/apk.XXXXXXXX")
trap 'rm -f "$tmp/Asuna.apk" "$tmp/env"; rmdir "$tmp"' EXIT
install -m 600 -- "$1" "$tmp/Asuna.apk"
printf '%s  %s\n' "$2" "$tmp/Asuna.apk" | sha256sum -c -
# Evitar publicar el instalador de administración por error.
if cmp -s "$tmp/Asuna.apk" /opt/asuna-nexus/app/asuna-nexus-admin.apk; then
    echo 'El APK de administración no es el cliente.' >&2
    exit 1
fi
install -d -o root -g asuna -m 750 "$config/cliente"
install -o root -g asuna -m 640 "$tmp/Asuna.apk" "$destino"
runuser -u asuna -- test -r "$destino"
cp -p "$env" "$tmp/env"
sed -E '/^[[:space:]]*(APK_CLIENTE|SHA256_CLIENTE|PILOTO_VALIDADO)=/d' "$env" > "$tmp/env"
printf '\nAPK_CLIENTE=%s\nSHA256_CLIENTE=%s\nPILOTO_VALIDADO=si\n' "$destino" "$2" >> "$tmp/env"
respaldo=$(mktemp "$config/env.antes-apk.XXXXXXXX")
cp -p "$env" "$respaldo"
echo "Configuración anterior: $respaldo"
mv "$tmp/env" "$env"
verificar() {
    curl -fsS --max-time 10 "$1/cliente/Asuna.apk" | sha256sum | grep -q "^$2 "
}
if systemctl restart asuna-nexus; then
    for i in {1..20}; do
        if verificar http://127.0.0.1:8788 "$2" 2>/dev/null; then
            if verificar https://asunabot.com "$2"; then
                echo 'APK verificado localmente y en HTTPS. Comprueba la entrega con un número de prueba.'
                exit 0
            fi
            echo 'APK local verificado. Falló la verificación pública, revisa el proxy HTTPS.' >&2
            exit 1
        fi
        sleep 1
    done
fi
echo 'Falló la carga local. Restaurando la configuración anterior.' >&2
cp -p "$respaldo" "$env"
systemctl restart asuna-nexus
exit 1
