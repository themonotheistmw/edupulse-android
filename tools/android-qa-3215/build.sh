#!/usr/bin/env bash
set -euo pipefail
: "${ANDROID_HOME:?Set the SDK path}" "${JAVA_HOME:?Set the JDK path}" "${EDUPULSE_APK_DIR:?Set the path to the two build-labelled APKs}"
export EDUPULSE_APK_DIR="$(realpath "$EDUPULSE_APK_DIR")"
src="$(dirname "$(realpath "$0")")"
out="$(realpath -m "${1:-OfflineCheck2.apk}")"
[[ ! -e "$out" && "$out" == *.apk ]] || { echo 'Choose a new .apk output path' >&2; exit 1; }
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir -p classes assets dex
cp "$src"/{AndroidManifest.xml,Check.java,prepare.py,verify.cjs} .
cp "$src"/assets/{test.js,fixture.js} assets/
sdk="$ANDROID_HOME"
b="$sdk/build-tools/36.0.0"
a="$sdk/platforms/android-36/android.jar"
python3 prepare.py
node verify.cjs
"$JAVA_HOME/bin/javac" --release 8 -classpath "$a" -d classes Check.java
"$b/d8" --min-api 28 --lib "$a" --output dex classes/org/edupulse/isolatedcheck/*.class
"$b/aapt" package -f -M AndroidManifest.xml -A assets -I "$a" -F base.apk
(cd dex; zip -q -u ../base.apk classes.dex)
"$b/zipalign" -f 4 base.apk aligned.apk
if [ ! -f disposable.p12 ]; then
"$JAVA_HOME/bin/keytool" -genkeypair -keyalg RSA -alias offline -keystore disposable.p12 -storepass temporary -dname 'CN=Offline Instrumentation Only' -validity 3 >/dev/null
fi
"$b/apksigner" sign --ks disposable.p12 --ks-pass pass:temporary --out lab.apk aligned.apk
"$b/apksigner" verify lab.apk
"$b/aapt" dump permissions lab.apk
if "$b/aapt" dump permissions lab.apk | grep -q uses-permission; then exit 1; fi
cp -n lab.apk "$out"
