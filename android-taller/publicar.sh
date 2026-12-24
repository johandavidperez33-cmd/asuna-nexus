#!/usr/bin/env bash
# Publica una versión nueva de la app del Taller. El teléfono la encuentra sola y la instala.
# Uso: android-taller/publicar.sh "qué cambió"
set -Eeuo pipefail
trap 'echo "No se publicó: falló el paso de la línea $LINENO"' ERR
cd "$(dirname "$(readlink -f "$0")")"
notas=${1:?Falta decir qué cambió, en una frase}
destino=${TALLER_APP:-/var/lib/asuna-taller/app}
export TALLER_FIRMA=${TALLER_FIRMA:-/root/asuna-firma-taller}
export GRADLE_USER_HOME=${GRADLE_USER_HOME:-/root/asuna-gradle}
sdk=$(sed -n 's/^sdk.dir=//p' local.properties 2>/dev/null || true); export ANDROID_HOME=${sdk:-${ANDROID_HOME:-/root/asuna-sdk-37}}
# Sin la firma de siempre, los teléfonos no podrían actualizarse.
[ -f "$TALLER_FIRMA/taller.jks" ] || { echo "No está la firma de la app en $TALLER_FIRMA"; exit 1; }

mkdir -p "$destino"
exec 9>"$destino/.publicando"; flock -n 9 || { echo "Ya se está publicando otra versión"; exit 1; }
publicado=$(node -p 'try{JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).codigo}catch{1}' "$destino/version.json")
codigo=$((publicado + 1))

# Compilar gasta mucha memoria: se hace aparte del taller, para no tumbar la conversación.
echo "Probando y compilando la versión $codigo…"
systemd-run --quiet --pipe --wait --collect -p MemoryMax=3G -p Nice=19 -p WorkingDirectory="$PWD" \
    -E TALLER_FIRMA -E GRADLE_USER_HOME -E ANDROID_HOME -E HOME=/root -E LANG=C.UTF-8 \
    ./gradlew --no-daemon -q -Pcodigo="$codigo" :app:testDebugUnitTest :app:assembleRelease

apk=app/build/outputs/apk/release/app-release.apk
bt=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
huella() { "$bt/apksigner" verify --print-certs "$1" | sed -nE 's/^Signer #1 certificate SHA-256 digest: //p'; }
firma=$(huella "$apk"); [ -n "$firma" ] || { echo "La app salió sin firma: no se publica"; exit 1; }
if [ -f "$destino/asuna-taller.apk" ] && [ "$firma" != "$(huella "$destino/asuna-taller.apk")" ]; then echo "La firma cambió: no se publica"; exit 1; fi
datos=$("$bt/aapt2" dump badging "$apk")
[[ "$datos" == *"versionCode='$codigo'"* ]] || { echo "La versión compilada no es la $codigo"; exit 1; }
nombre=$(sed -nE "s/^package: .*versionName='([^']*)'.*/\1/p" <<<"$datos")

# Primero la app y de último la ficha: así nadie ve una versión que todavía no está.
if [ -f "$destino/asuna-taller.apk" ]; then cp "$destino/asuna-taller.apk" "$destino/anterior.apk"; fi
cp "$apk" "$destino/nueva.apk"; mv "$destino/nueva.apk" "$destino/asuna-taller.apk"
node -e 'const f=require("fs"),[,d,codigo,nombre,notas]=process.argv;
const sha256=require("crypto").createHash("sha256").update(f.readFileSync(d+"/asuna-taller.apk")).digest("hex");
f.writeFileSync(d+"/version.tmp",JSON.stringify({codigo:Number(codigo),nombre,sha256,notas:notas.slice(0,300)}));f.renameSync(d+"/version.tmp",d+"/version.json")' "$destino" "$codigo" "$nombre" "$notas"
echo "Publicada la versión $nombre. El teléfono la encuentra solo."
