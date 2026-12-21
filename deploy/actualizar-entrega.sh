#!/usr/bin/env bash
# Actualización del piloto 0.17 sin cambiar la base de datos ni las claves.
set -euo pipefail
base=86c267b3e65812b9023fa1790536081740f8268f
nuevo=6c75ac57919d4d32b97c21e036d6bac0f8b312c5
if (( $# != 0 && $# != 2 )); then
    echo 'Uso: sudo bash actualizar-entrega.sh [ /ruta/Asuna.apk SHA256_OFICIAL ]' >&2
    exit 2
fi
if (( $# == 2 )); then
    [[ $1 == /*/Asuna.apk && -s $1 && $2 =~ ^[a-f0-9]{64}$ ]] || { echo 'Comprueba la ruta absoluta de Asuna.apk y su SHA-256 oficial.' >&2; exit 2; }
    [[ $(sha256sum < "$1") == "$2  -" ]] || { echo 'SHA-256 incorrecto.' >&2; exit 2; }
fi
cd /opt/asuna-nexus
exec 9>/run/asuna-piloto.lock
flock -n 9 || { echo 'Ya hay una operación en curso.' >&2; exit 1; }
actual=$(git rev-parse HEAD)
[[ $actual == "$base" || $actual == "$nuevo" ]] || { echo "Versión distinta del piloto previsto. $actual" >&2; exit 1; }
[[ -z $(git status --porcelain) ]] || { echo 'Hay cambios locales. No se sobrescribieron.' >&2; exit 1; }
if systemctl is-active --quiet asuna-actualizar.timer || systemctl is-active --quiet asuna-actualizar.service; then
    echo 'El actualizador de main sigue activo. Comprueba la instalación del piloto.' >&2
    exit 1
fi
systemctl is-active --quiet asuna-nexus
salud() {
    curl -fsS --max-time 3 http://127.0.0.1:8787/v1/salud | grep -Fq "\"version\":\"${1:0:7}\"" &&
        curl -fsS --max-time 3 http://127.0.0.1:8788/cliente/ -o /dev/null
}
salud "$actual" || { echo 'No se encontró el piloto activo en los puertos locales.' >&2; exit 1; }
if [[ $actual == "$base" ]]; then
    git cat-file -e "$nuevo^{commit}" 2>/dev/null || git fetch --no-tags https://github.com/johandavidperez33-cmd/asuna-nexus.git "$nuevo"
    [[ $(git rev-parse "$nuevo^^") == "$base" ]]
    git diff --quiet "$base" "$nuevo" -- package.json package-lock.json src/storage
    previo=$(git symbolic-ref --quiet --short HEAD || true)
    respaldo=$(mktemp -d /root/asuna-entrega.XXXXXXXX)
    cp -a /etc/asuna-nexus/env "$respaldo/"
    echo "Respaldo privado en $respaldo"
    restaurar() {
        trap - EXIT
        echo 'Restaurando el código anterior. Se mantienen las sesiones y datos actuales.' >&2
        systemctl stop asuna-nexus
        if [[ -n $previo ]]; then git switch "$previo"; else git switch --detach "$base"; fi
        systemctl reset-failed asuna-nexus || true
        systemctl start asuna-nexus
        exit 1
    }
    trap restaurar EXIT
    systemctl stop asuna-nexus
    cp -a /var/lib/asuna-nexus "$respaldo/datos"
    git switch --detach "$nuevo"
    systemctl start asuna-nexus
    for i in {1..25}; do
        if salud "$nuevo" 2>/dev/null; then break; fi
        sleep 1
    done
    salud "$nuevo" || exit 1
    trap - EXIT
fi
echo 'Actualización 6c75ac5 activa.'
flock -u 9
if (( $# == 2 )); then
    exec bash deploy/habilitar-apk.sh "$1" "$2"
fi
if curl -fsS --max-time 15 http://127.0.0.1:8788/cliente/Asuna.apk -o /dev/null 2>/dev/null; then
    echo 'El servicio local ofrece Asuna.apk. Verifica la recepción con un número de prueba.'
else
    echo 'Solo activación web. Para habilitar el documento repite con la ruta y el SHA-256 oficial.'
fi
