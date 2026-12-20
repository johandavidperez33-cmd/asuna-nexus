#!/usr/bin/env bash
# Publica la app en GitHub Releases: la app instalada la detecta y se actualiza sola.
# Necesita la llave de firma en android/firma/ (nexus.jks + firma.properties). NO está en el repositorio.
# Uso: herramientas/publicar-app.sh "Qué cambió"
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f android/firma/nexus.jks ] || { echo "❌ Falta android/firma/nexus.jks (la llave de firma)"; exit 1; }
NOTAS="${1:-Mejoras y arreglos}"
G=android/app/build.gradle.kts
COD=$(( $(grep -oP 'versionCode = \K\d+' $G) + 1 ))
sed -i "s/versionCode = [0-9]*/versionCode = $COD/; s/versionName = \"[^\"]*\"/versionName = \"2.0.$COD\"/" $G
(cd android && ./gradlew --offline -q assembleDebug)
APK=android/app/build/outputs/apk/debug/app-debug.apk
REPO=johandavidperez33-cmd/asuna-nexus
git add $G && git commit -qm "App 2.0.$COD" && git push -q origin HEAD:main
ID=$(gh api "repos/$REPO/releases" -f tag_name="app-v$COD" -f target_commitish=main -f name="2.0.$COD" -f body="$NOTAS" --jq .id)
gh api -X POST "https://uploads.github.com/repos/$REPO/releases/$ID/assets?name=asuna-nexus-admin.apk" -H "Content-Type: application/vnd.android.package-archive" --input "$APK" --jq .browser_download_url
echo "✅ Publicada 2.0.$COD"
