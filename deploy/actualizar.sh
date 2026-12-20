#!/usr/bin/env bash
# Auto-actualización: si main cambió en GitHub, baja, prueba y reinicia. Si las pruebas fallan, vuelve atrás.
set -euo pipefail
cd /opt/asuna-nexus
# yt-dlp: YouTube cambia seguido; se actualiza una vez al día (si no, #play deja de funcionar).
SELLO=/var/lib/asuna-nexus-ytdlp.sello
if [ ! -f "$SELLO" ] || [ -n "$(find "$SELLO" -mmin +1440 2>/dev/null)" ]; then
    touch "$SELLO"
    /usr/local/bin/yt-dlp -U >/dev/null 2>&1 && echo "yt-dlp: $(/usr/local/bin/yt-dlp --version)" || true
fi
git fetch -q origin main
ANTES=$(git rev-parse HEAD); NUEVO=$(git rev-parse origin/main)
[ "$ANTES" = "$NUEVO" ] && exit 0
echo "Actualizando ${ANTES:0:7} -> ${NUEVO:0:7}"
git reset -q --hard "$NUEVO"
if ! git diff --quiet "$ANTES" "$NUEVO" -- package-lock.json; then npm ci --omit=dev --no-audit --no-fund; fi
if npm test >/tmp/asuna-pruebas.log 2>&1; then
    cmp -s deploy/asuna-nexus.service /etc/systemd/system/asuna-nexus.service || { cp deploy/asuna-nexus.service /etc/systemd/system/; systemctl daemon-reload; }
    systemctl restart asuna-nexus
    echo "✅ Actualizado y reiniciado"
else
    echo "❌ Pruebas fallaron, vuelvo a ${ANTES:0:7} (ver /tmp/asuna-pruebas.log)"
    git reset -q --hard "$ANTES"
    exit 1
fi
