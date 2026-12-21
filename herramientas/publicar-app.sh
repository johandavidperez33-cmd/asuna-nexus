#!/usr/bin/env bash
# Publica una versión nueva de la app: la app instalada la detecta sola (lee https://asunabot.com/app/version.json, que sirve el propio bot).
# Necesita la llave de firma en android/firma/ (nexus.jks + firma.properties). NO está en el repositorio.
# Uso: herramientas/publicar-app.sh "Qué cambió"
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f android/firma/nexus.jks ] || { echo "❌ Falta android/firma/nexus.jks (la llave de firma)"; exit 1; }
NOTAS="${1:-Mejoras y arreglos}"
G=android/app/build.gradle.kts
COD=$(( $(grep -oP 'versionCode = \K\d+' $G) + 1 ))
sed -i "s/versionCode = [0-9]*/versionCode = $COD/; s/versionName = \"[^\"]*\"/versionName = \"2.0.$COD\"/" $G
(cd android && ./gradlew ${GRADLE_OPCIONES:---offline} -q assembleDebug)
mkdir -p app
cp android/app/build/outputs/apk/debug/app-debug.apk app/asuna-nexus-admin.apk
URL="https://asunabot.com/app/asuna-nexus-admin.apk"
SHA=$(sha256sum app/asuna-nexus-admin.apk | cut -d' ' -f1)
NOTAS="$NOTAS" COD="$COD" URL="$URL" SHA="$SHA" node -e 'const e=process.env;console.log(JSON.stringify({codigo:+e.COD,nombre:"2.0."+e.COD,notas:e.NOTAS,apk:e.URL,sha256:e.SHA},null,1))' > app/version.json
git add $G app/ && git commit -qm "App 2.0.$COD: $NOTAS"
echo "✅ Lista 2.0.$COD. Queda publicada cuando este commit esté en /opt/asuna-nexus (no hace falta reiniciar)"
