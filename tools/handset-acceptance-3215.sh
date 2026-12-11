#!/usr/bin/env bash
set -euo pipefail
unset GOOGLE_APPLICATION_CREDENTIALS FIREBASE_TOKEN GCLOUD_PROJECT GOOGLE_CLOUD_PROJECT FIREBASE_CONFIG FIREBASE_DATABASE_URL FIREBASE_AUTH_EMULATOR_HOST FIREBASE_DATABASE_EMULATOR_HOST
export GCLOUD_PROJECT=demo-edupulse GOOGLE_CLOUD_PROJECT=demo-edupulse
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
adb -d get-state
test "$(adb -d shell getprop ro.build.version.sdk | tr -d '\r')" = 35
export ANDROID_SERIAL="$(adb -d get-serialno)"
for p in com.monotheistmw.edupulse.qa3215 com.monotheistmw.edupulse.founder.qa3215; do
  if adb shell pm path "$p" | grep -q '^package:'; then echo 'QA package already exists; refusing to overwrite'; exit 1; fi
done
for port in 9000 9099 9085 9091; do
  if adb reverse --list | grep -q "tcp:$port "; then echo 'Existing reverse mapping; refusing to replace'; exit 1; fi
done
dir="$(mktemp -d "$RUNNER_TEMP/edupulse-qa3215.XXXXXX")"
cleanup(){
  for port in 9000 9099 9085 9091; do adb reverse --remove "tcp:$port" >/dev/null 2>&1 || true; done
  for p in com.monotheistmw.edupulse.qa3215 com.monotheistmw.edupulse.founder.qa3215; do adb uninstall "$p" >/dev/null 2>&1 || true; done
  rm -rf -- "$dir"
}
trap cleanup EXIT
git archive HEAD | tar -x -C "$dir"
cd "$dir"
python3 - <<'PY'
from pathlib import Path
p=Path('app/build.gradle')
s=p.read_text()
old="applicationId = founderEdition ? 'com.monotheistmw.edupulse.founder' : 'com.monotheistmw.edupulse'"
assert old in s
p.write_text(s.replace(old,"applicationId = founderEdition ? 'com.monotheistmw.edupulse.founder.qa3215' : 'com.monotheistmw.edupulse.qa3215'"))
p=Path('app/src/main/java/com/monotheistmw/edupulse/MainActivity.java')
s=p.read_text();p.write_text(s.replace('"com.monotheistmw.edupulse.founder".equals(getPackageName())','"com.monotheistmw.edupulse.founder.qa3215".equals(getPackageName())'))
p=Path('firebase/android-account-acceptance.py')
s=p.read_text()
old='package = "com.monotheistmw.edupulse" + (".founder" if edition=="Founder" else "")'
assert old in s
s=s.replace(old,old+' + ".qa3215"')
s=s.replace("html = html.replace('https://edupulse-pin-reset.onrender.com/resetSchoolPin',\n                        'http://127.0.0.1:9091/resetSchoolPin')","html = html.replace('https://edupulse-pin-reset.onrender.com/','http://127.0.0.1:9091/')")
p.write_text(s)
PY
mkdir -p "$dir/bin" app/build/generated/uiVendorAssets/ui-vendor
if [[ -d "$HOME/Tools/edupulse-vendor-cache" ]]; then cp -R "$HOME/Tools/edupulse-vendor-cache/." app/build/generated/uiVendorAssets/ui-vendor/; fi
cat > "$dir/bin/gradle" <<'SH'
#!/usr/bin/env bash
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
exec "$HOME/Tools/gradle-8.13/bin/gradle" --no-daemon --max-workers=1 -Dorg.gradle.jvmargs=-Xmx1536m "$@"
SH
chmod 700 "$dir/bin/gradle"
export PATH="$dir/bin:$PATH"
npm ci --prefix firebase/account-service --omit=dev --no-audit --no-fund
cd firebase
node -e 'const fs=require("node:fs");if(fs.existsSync("package.json"))throw Error("Unexpected manifest");fs.writeFileSync("package.json",JSON.stringify({private:true,dependencies:{"firebase-tools":"14.27.0"},overrides:{"bare-fs":"4.8.4"}}))'
npm install --no-audit --no-fund --omit=optional
CI=true ./node_modules/.bin/firebase emulators:exec --project demo-edupulse --only auth,database 'cd .. && python3 firebase/android-account-acceptance.py'
echo 'Android 15 isolated School and Founder account acceptance passed. Released apps were not overwritten.'
