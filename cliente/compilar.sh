#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
B="${ANDROID_HOME}/build-tools/35.0.0"
J="${ANDROID_HOME}/platforms/android-35/android.jar"
D=$(mktemp -d)
mkdir "$D/classes"
"$B/aapt2" compile --dir res -o "$D/res.zip"
"$B/aapt2" link -I "$J" --manifest AndroidManifest.xml -A assets -o "$D/base.apk" "$D/res.zip"
javac --release 8 -classpath "$J" -d "$D/classes" src/Main.java
"$B/d8" --lib "$J" --min-api 26 --output "$D" "$D"/classes/app/asunanexus/cliente/*.class
(cd "$D"; zip -q base.apk classes.dex)
"$B/zipalign" -f 4 "$D/base.apk" "$D/aligned.apk"
"$B/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KS_PASS --out "$D/Asuna.apk" "$D/aligned.apk"
"$B/apksigner" verify --verbose "$D/Asuna.apk"
echo "$D/Asuna.apk"
