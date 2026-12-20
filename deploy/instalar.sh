#!/usr/bin/env bash
# Instala Asuna Nexus en un VPS Ubuntu limpio. Ejecutar como root UNA vez:
#   curl -fsSL https://raw.githubusercontent.com/<usuario>/asuna-nexus/main/deploy/instalar.sh -o instalar.sh
#   sudo bash instalar.sh https://github.com/<usuario>/asuna-nexus.git
# El bot NO corre como root: se crea el usuario "asuna".
set -euo pipefail
REPO="${1:?Uso: bash instalar.sh <url-del-repositorio>}"
NODE_VERSION="${NODE_VERSION:-22}"

[ "$(id -u)" -eq 0 ] || { echo "❌ Ejecuta con sudo"; exit 1; }
echo "📦 Paquetes del sistema…"
apt-get update -y
apt-get install -y ca-certificates curl git ffmpeg xz-utils python3 fonts-dejavu-core
# yt-dlp (para #play y #video): binario oficial del proyecto, se actualiza con 'yt-dlp -U'
curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
chmod 755 /usr/local/bin/yt-dlp

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_VERSION" ]; then
  echo "🟢 Instalando Node.js $NODE_VERSION LTS (binario oficial de nodejs.org)…"
  ARCH=$(uname -m); case "$ARCH" in x86_64) ARCH=x64;; aarch64) ARCH=arm64;; esac
  VER=$(curl -fsSL https://nodejs.org/dist/index.json | grep -o "\"version\":\"v${NODE_VERSION}\.[0-9.]*\"" | head -1 | cut -d'"' -f4)
  curl -fsSLO "https://nodejs.org/dist/${VER}/node-${VER}-linux-${ARCH}.tar.xz"
  curl -fsSL "https://nodejs.org/dist/${VER}/SHASUMS256.txt" | grep "node-${VER}-linux-${ARCH}.tar.xz" | sha256sum -c -
  tar -xJf "node-${VER}-linux-${ARCH}.tar.xz" -C /usr/local --strip-components=1
  rm -f "node-${VER}-linux-${ARCH}.tar.xz"
fi
node -v

id asuna >/dev/null 2>&1 || useradd --system --home /var/lib/asuna-nexus --shell /usr/sbin/nologin asuna
install -d -o asuna -g asuna -m 700 /var/lib/asuna-nexus
install -d -m 755 /etc/asuna-nexus

if [ ! -d /opt/asuna-nexus/.git ]; then git clone "$REPO" /opt/asuna-nexus; fi
cd /opt/asuna-nexus
npm ci --omit=dev
echo "🧪 Probando…"
npm test

if [ ! -f /etc/asuna-nexus/env ]; then
  read -rp "Número del Owner (con código de país, ej 573001234567): " OWNER
  while :; do
    read -rsp "Clave para el panel/app (mínimo 12 caracteres, no se ve al escribir): " CLAVE; echo
    [ "${#CLAVE}" -ge 12 ] && break
    echo "❌ Muy corta (${#CLAVE}). Intenta otra vez."
  done
  cp .env.example /etc/asuna-nexus/env
  sed -i "s/^NEXUS_OWNERS=.*/NEXUS_OWNERS=${OWNER//[^0-9,]/}/" /etc/asuna-nexus/env
  node herramientas/clave.ts "$CLAVE" | while IFS='=' read -r k v; do sed -i "s|^$k=.*|$k=$v|" /etc/asuna-nexus/env; done
  unset CLAVE
  sed -i "s|^NEXUS_CLAVE_BOVEDA=.*|NEXUS_CLAVE_BOVEDA=$(head -c 32 /dev/urandom | base64)|" /etc/asuna-nexus/env
  chmod 600 /etc/asuna-nexus/env
fi

cp deploy/asuna-nexus.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now asuna-nexus
sleep 3
systemctl --no-pager status asuna-nexus | head -5
echo "✅ Listo. Logs: journalctl -u asuna-nexus -f"
echo "   Para vincular el número principal: usa la API (POST /v1/subbots) o pon NEXUS_NUMERO_PRINCIPAL y mira los logs."
