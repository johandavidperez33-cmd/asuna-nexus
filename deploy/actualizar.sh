#!/usr/bin/env bash
# Actualiza el bot con lo último de GitHub. Si las pruebas fallan, NO se aplica nada (vuelve a la versión anterior).
# Uso (como root): bash /opt/asuna-nexus/deploy/actualizar.sh
set -euo pipefail
cd /opt/asuna-nexus
ANTES=$(git rev-parse HEAD)
echo "💾 Copia de seguridad antes de actualizar…"
sudo -u asuna node herramientas/copia.ts /var/lib/asuna-nexus
git fetch --depth 50 origin main
git reset --hard origin/main
npm ci --omit=dev
if ! npm test; then
  echo "🔴 Las pruebas fallaron: vuelvo a la versión $ANTES"
  git reset --hard "$ANTES"; npm ci --omit=dev
  exit 1
fi
cp deploy/asuna-nexus.service /etc/systemd/system/ && systemctl daemon-reload
systemctl restart asuna-nexus
sleep 5
if ! curl -fsS http://127.0.0.1:8787/v1/listo >/dev/null; then
  echo "🔴 El bot no quedó listo: vuelvo a $ANTES"
  git reset --hard "$ANTES"; npm ci --omit=dev; systemctl restart asuna-nexus
  exit 1
fi
echo "✅ Actualizado a $(git rev-parse --short HEAD)"
