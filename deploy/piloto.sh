#!/bin/bash
# Ejecutar como root desde systemd-run. Solo admite la revisión probada.
set -euo pipefail
trap 'echo "Error en línea $LINENO" >&2' ERR
cd /opt/asuna-nexus
exec 9>/run/asuna-piloto.lock
flock -n 9
base=652e027a79164e04602cca8a589444c45e835f3f
nuevo=d0438a63c9bf06a1655de744842dd87ba1f0daa2
datos=/var/lib/asuna-nexus
config=/etc/caddy/Caddyfile
env=/etc/asuna-nexus/env
timer=asuna-actualizar.timer
rama=$(git symbolic-ref --short HEAD)
comprobar() {
    test "$(git rev-parse HEAD)" = "$base"
    test "$(git rev-parse "$nuevo^")" = "$base"
    test -z "$(git status --porcelain)"
    git diff --quiet "$base" "$nuevo" -- package.json package-lock.json
    systemctl is-active --quiet asuna-nexus
    systemctl is-active --quiet caddy
    test -s "$datos/nexus.db"
    grep -qx 'NEXUS_DATOS=/var/lib/asuna-nexus' "$env"
    grep -Eq '^CLAVE_CLIENTE=[a-fA-F0-9]{64}$' "$env"
    test "$(grep -c '^CLAVE_CLIENTE=' "$env")" = 1
    test -z "$(ss -H -lnt 'sport = :8788')"
}
echo 'Comprobando versión, servicios y configuración'
comprobar
b=$(mktemp -d /root/asuna-previo.XXXXXXXX)
echo "Respaldo privado: $b"
cp -a "$config" "$env" "$b/"
# Aceptar exclusivamente la ruta adicional, conservando los demás servicios.
sed '/^asunabot\.com[[:space:]]*{/a\
    reverse_proxy /cliente/* 127.0.0.1:8788 {\
        header_up X-Real-IP {remote_host}\
    }' "$config" > "$b/candidato"
cmp "$b/candidato" /root/Caddyfile-piloto
grep -qF 'reverse_proxy /cliente/* 127.0.0.1:8788' "$b/candidato"
caddy validate --config "$b/candidato" --adapter caddyfile
systemctl is-active --quiet "$timer"
systemctl is-enabled --quiet "$timer"
fase=0
recuperar() {
    trap - EXIT
    echo "Instalación interrumpida en fase $fase"
    if ((fase>=3)); then
        cat "$b/Caddyfile" > "$config"
        systemctl reload caddy || echo 'Revisar Caddy'
    fi
    if ((fase>=2)); then
        systemctl stop asuna-nexus
        git switch "$rama"
        test "$(git rev-parse HEAD)" = "$base"
        mv "$datos" "$b/datos-piloto"
        cp -a "$b/datos" "$datos"
    fi
    if ((fase>=1)); then
        systemctl reset-failed asuna-nexus || true
        systemctl start asuna-nexus
    fi
    systemctl enable --now "$timer"
    echo 'Piloto cancelado. Verifica la versión y el estado del servicio.'
}
trap recuperar EXIT
systemctl disable --now "$timer"
test "$(systemctl show -p ActiveState --value asuna-actualizar.service)" = inactive
comprobar
fase=1
systemctl stop asuna-nexus
cp -a "$datos" "$b/datos"
cmp "$datos/nexus.db" "$b/datos/nexus.db"
git switch --detach "$nuevo"
fase=2
systemctl start asuna-nexus
salud() {
    curl -fsS --max-time 3 "$1/v1/salud" | grep -q d0438a6
}
registro() {
    local estado
    estado=$(curl -sS --max-time 8 -o "$b/respuesta" -w '%{http_code}' -H 'Content-Type: application/json' -d '{"accion":"registro"}' "$1/cliente/api")
    test "$estado" = 400 && grep -qx null "$b/respuesta"
}
for i in {1..30}; do
    if salud http://127.0.0.1:8787 2>/dev/null; then break; fi
    sleep 1
done
salud http://127.0.0.1:8787
registro http://127.0.0.1:8788
fase=3
cat "$b/candidato" > "$config"
systemctl reload caddy
trap - EXIT
echo 'Piloto activo localmente. Actualizador pausado.'
if salud https://asunabot.com && registro https://asunabot.com; then
    echo 'PILOTO OK: d0438a6, registro incompleto rechazado con HTTP 400'
else
    echo 'Revisar HTTPS público. No repetir la instalación.'
    exit 1
fi
