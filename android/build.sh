#!/usr/bin/env bash
# Construit l'APK sans Android Studio : aapt2 + javac + dx + apksigner (paquets Debian/Ubuntu).
#   apt-get install aapt apksigner zipalign dalvik-exchange default-jdk-headless zip
# Les classes Android de référence viennent de Maven Central (android-all, API 34).
# Signature : ANDROID_KEYSTORE et ANDROID_KEYSTORE_PASS ; sinon une clé locale est créée (jamais versionnée).
set -euo pipefail
cd "$(dirname "$0")"
V=14-robolectric-10818077; CODE=${VERSION_CODE:-1}; NAME=${VERSION_NAME:-1.0.0}
KS=${ANDROID_KEYSTORE:-atelier.keystore}; PASS=${ANDROID_KEYSTORE_PASS:-atelier-cao}
SHA=94b1490a891e9be559aa35c87cd8a0c163f32d83
JAR=build/android-all.jar
[ -f ../dist/index.html ] || { echo "Lancez d'abord : npm run build" >&2; exit 1; }
mkdir -p build
if [ ! -f "$JAR" ]; then curl -fSL --retry 3 -o "$JAR.part" "https://repo1.maven.org/maven2/org/robolectric/android-all/$V/android-all-$V.jar"; mv "$JAR.part" "$JAR"; fi
echo "$SHA  $JAR" | sha1sum -c --quiet -
# chaque construction part d'un dossier neuf
W=$(mktemp -d build/tmp.XXXXXX); mkdir -p "$W/assets" "$W/classes"
cp -r ../dist "$W/assets/www"
aapt2 compile --dir res -o "$W/res.zip"
aapt2 link -o "$W/base.apk" -I "$JAR" --manifest AndroidManifest.xml -A "$W/assets" --min-sdk-version 29 --target-sdk-version 34 --version-code "$CODE" --version-name "$NAME" "$W/res.zip"
javac --release 8 -Xlint:-options -encoding UTF-8 -cp "$JAR" -d "$W/classes" $(find src -name '*.java')
dalvik-exchange --dex --min-sdk-version=29 --output="$W/classes.dex" "$W/classes"
(cd "$W" && zip -qj base.apk classes.dex)
zipalign -f -p 4 "$W/base.apk" "$W/aligned.apk"
if [ ! -f "$KS" ]; then keytool -genkeypair -keystore "$KS" -storetype PKCS12 -storepass "$PASS" -alias atelier -keyalg RSA -keysize 3072 -validity 18250 -dname "CN=Atelier CAO"; echo "Clé créée : $KS (à conserver : elle est nécessaire pour les mises à jour)"; fi
apksigner sign --ks "$KS" --ks-pass "pass:$PASS" --ks-key-alias atelier --out "build/AtelierCAO-$NAME.apk" "$W/aligned.apk"
apksigner verify --verbose "build/AtelierCAO-$NAME.apk" | head -8
ls -l "build/AtelierCAO-$NAME.apk"
