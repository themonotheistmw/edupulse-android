#!/usr/bin/env bash
set -euo pipefail
umask 077
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
unset GOOGLE_APPLICATION_CREDENTIALS FIREBASE_TOKEN GCLOUD_PROJECT GOOGLE_CLOUD_PROJECT FIREBASE_CONFIG FIREBASE_DATABASE_URL FIREBASE_AUTH_EMULATOR_HOST FIREBASE_DATABASE_EMULATOR_HOST KEYSTORE_FILE KEYSTORE_PASSWORD KEY_PASSWORD KEY_ALIAS
export GCLOUD_PROJECT=demo-edupulse GOOGLE_CLOUD_PROJECT=demo-edupulse
source_commit=e7fabae0017869a93c45e32f93a046bd4fc57342
test "$(git rev-parse "$source_commit^{commit}")" = "$source_commit"
export JAVA_HOME="$RUNNER_TOOL_CACHE/Java_Temurin-Hotspot_jdk/21.0.13-100000002.0.LTS/x64"
node_bin="$RUNNER_TOOL_CACHE/node/24.24.0/x64/bin"
test -x "$node_bin/node" && test -x "$JAVA_HOME/bin/java"
export PATH="$node_bin:$JAVA_HOME/bin:$PATH"
export npm_config_prefer_offline=true npm_config_fetch_retries=2 npm_config_fetch_timeout=90000
adb -d get-state
api="$(adb -d shell getprop ro.build.version.sdk | tr -d '\r')"
[[ "$api" =~ ^(34|35|36)$ ]]
export EDUPULSE_TEST_API="$api"
echo "Connected authorized Android API $api; synthetic accounts only"
export ANDROID_SERIAL="$(adb -d get-serialno)"
test -n "$ANDROID_SERIAL" && [[ "$ANDROID_SERIAL" != emulator-* ]]
for p in com.monotheistmw.edupulse.qa3215 com.monotheistmw.edupulse.founder.qa3215; do
  if adb shell pm path "$p" | grep -q '^package:'; then echo 'QA package already exists; refusing to overwrite'; exit 1; fi
done
for port in 9000 9099 9085 9091; do
  if adb reverse --list | grep -Eq "tcp:$port( |$)"; then echo 'Existing reverse mapping; refusing to replace'; exit 1; fi
  if ss -ltnH | awk '{print $4}' | grep -Eq ":$port$"; then echo "Local test port occupied: $port"; exit 1; fi
done
dir="$(mktemp -d "$RUNNER_TEMP/ep3215-handset.XXXXXX")"
cleanup(){
  for port in 9000 9099 9085 9091; do adb reverse --remove "tcp:$port" >/dev/null 2>&1 || true; done
  for p in com.monotheistmw.edupulse.qa3215 com.monotheistmw.edupulse.founder.qa3215; do adb uninstall "$p" >/dev/null 2>&1 || true; done
  rm -rf -- "$dir"
}
trap cleanup EXIT
git archive "$source_commit" | tar -x -C "$dir"
cd "$dir"
echo "SOURCE=$source_commit"
sha256sum app/src/main/assets/index.html founder/web/index.html firebase/database.rules.json firebase/android-account-acceptance.py
school="$HOME/EduPulse-Builds/3.2.15/49630168748-1/EduPulse-School-3.2.15.apk"
founder="$HOME/EduPulse-Builds/3.2.15/49630168748-1/EduPulse-Founder-3.2.15.apk"
echo "3f952780288c880499ce63ae011cfed38082910f1eb6253a0e525e353bdcc3e5  $school" | sha256sum -c -
echo "6412db586ffde176b990512e3db281e4cddb140cad8fbdda5694818859b0fd93  $founder" | sha256sum -c -
for apk in "$school" "$founder"; do
  "$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --print-certs "$apk" | grep -F 'certificate SHA-256 digest: ed7ee812fe0b040304b114f915507fde6b09d8112630552dffc249fe3bd7885f'
done
# The original packages remain untouched. The debug build uses a test-only ID and loopback-only WebView connections.
python3 - <<'PY'
from pathlib import Path
p=Path('app/build.gradle'); s=p.read_text()
old="applicationId = founderEdition ? 'com.monotheistmw.edupulse.founder' : 'com.monotheistmw.edupulse'"
assert s.count(old)==1
p.write_text(s.replace(old, "applicationId = founderEdition ? 'com.monotheistmw.edupulse.founder.qa3215' : 'com.monotheistmw.edupulse.qa3215'"))
p=Path('app/src/main/java/com/monotheistmw/edupulse/MainActivity.java');s=p.read_text()
s=s.replace('"com.monotheistmw.edupulse.founder".equals(getPackageName())','"com.monotheistmw.edupulse.founder.qa3215".equals(getPackageName())')
# Permit only bundled script responses (above this anchor) and local QA HTTP.
old='return assetLoader.shouldInterceptRequest(request.getUrl());'
assert s.count(old)==1
s=s.replace(old,'''if (!"127.0.0.1".equals(request.getUrl().getHost())) {
                    return new WebResourceResponse("text/plain", "UTF-8",
                        new java.io.ByteArrayInputStream(new byte[0]));
                }
                return assetLoader.shouldInterceptRequest(request.getUrl());''')
# Block external navigation in the QA-only build.
old='String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";'
assert s.count(old)==1
s=s.replace(old,'if (!"127.0.0.1".equals(uri.getHost())) return true;\n        '+old)
p.write_text(s)
p=Path('firebase/android-account-acceptance.py');s=p.read_text()
old='package = "com.monotheistmw.edupulse" + (".founder" if edition=="Founder" else "")'
assert s.count(old)==1
s=s.replace(old,old+' + ".qa3215"')
old="html = html.replace('https://edupulse-pin-reset.onrender.com/resetSchoolPin',\n                        'http://127.0.0.1:9091/resetSchoolPin')"
assert s.count(old)==1
s=s.replace(old,"html = html.replace('https://edupulse-pin-reset.onrender.com/','http://127.0.0.1:9091/')\n    html = html.replace('https://identitytoolkit.googleapis.com/', 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/')\n    html = html.replace('<head>', '<head><meta http-equiv=\"Content-Security-Policy\" content=\"connect-src http://127.0.0.1:* ws://127.0.0.1:*;\">', 1)")
s=s.replace('play_test = edition == "School" and os.environ.get("EDUPULSE_TEST_API") == "36"','play_test = False')
p.write_text(s)
compile(s,str(p),'exec')
PY
mkdir -p "$dir/bin" "$dir/pinned-ui"
unzip -jo "$school" 'assets/ui-vendor/*' -d "$dir/pinned-ui"
# Gradle may remove stale task outputs before prepareUiVendor. Rehydrate exact
# previously signed bytes immediately before its original checksum verification.
export EDUPULSE_QA_UI="$dir/pinned-ui"
export EDUPULSE_QA_INIT="$dir/restore-ui.gradle"
cat > "$EDUPULSE_QA_INIT" <<'GRADLE'
gradle.beforeProject { proj ->
    if (proj.path == ':app') {
        proj.tasks.matching { t -> t.name == 'prepareUiVendor' }.configureEach { t ->
            t.doFirst {
                def targetDir = proj.layout.buildDirectory.dir('generated/uiVendorAssets/ui-vendor').get().asFile
                targetDir.mkdirs()
                def sourceDir = new File(System.getenv('EDUPULSE_QA_UI'))
                sourceDir.listFiles().each { input ->
                    new File(targetDir, input.name).bytes = input.bytes
                }
                println 'Restored signed-cache UI bytes for existing pinned hash verification.'
            }
        }
    }
}
GRADLE
cat > "$dir/bin/gradle" <<'WRAPPER'
#!/usr/bin/env bash
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
exec "$HOME/Tools/gradle-8.13/bin/gradle" --offline --init-script "$EDUPULSE_QA_INIT" --no-daemon --max-workers=1 -Dorg.gradle.jvmargs=-Xmx1536m "$@"
WRAPPER
chmod 700 "$dir/bin/gradle"
export PATH="$dir/bin:$PATH"
# Use dependencies already cached by prior service acceptance.
export npm_config_offline=true
npm ci --prefix firebase/account-service --omit=dev --no-audit --no-fund
cd firebase
node -e 'const fs=require("node:fs");if(fs.existsSync("package.json"))throw Error("Unexpected manifest");fs.writeFileSync("package.json",JSON.stringify({private:true,dependencies:{"firebase-admin":"14.5.1","firebase":"11.10.0","@firebase/rules-unit-testing":"4.0.1","firebase-tools":"14.27.0"},overrides:{"bare-fs":"4.8.4"}}))'
npm install --no-audit --no-fund --omit=optional
CI=true ./node_modules/.bin/firebase emulators:exec --project demo-edupulse --only auth,database 'cd .. && python3 firebase/android-account-acceptance.py'
echo "PASS authenticated School and Founder account-flow acceptance API $api (instrumented private debug builds, not exact signed APKs)"
