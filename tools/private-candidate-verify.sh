#!/usr/bin/env bash
# Private test workflow only. No deployment, signing keys, or release API access.
set -Eeuo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$(git rev-parse HEAD)" = "${GITHUB_SHA:?Run only from the private verification workflow}"
test "${GITHUB_REF:-}" = refs/heads/repair/3.2.14-final
test -z "$(git status --porcelain)"
# A demo project and localhost-only emulator URLs are the sole test targets.
unset GOOGLE_APPLICATION_CREDENTIALS FIREBASE_TOKEN GCLOUD_PROJECT GOOGLE_CLOUD_PROJECT FIREBASE_CONFIG FIREBASE_DATABASE_URL FIREBASE_AUTH_EMULATOR_HOST FIREBASE_DATABASE_EMULATOR_HOST
export GCLOUD_PROJECT=demo-edupulse
export GOOGLE_CLOUD_PROJECT=demo-edupulse
export ANDROID_HOME="$HOME/Android/Sdk"
OUT="${RUNNER_TEMP:?}/edupulse-private-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
mkdir -m 700 "$OUT"
git rev-parse HEAD > "$OUT/source-commit.txt"
exec > >(tee "$OUT/verification.log") 2>&1
node --version
npm_config_engine_strict=true npm ci --prefix firebase/account-service --omit=dev --no-audit --no-fund
node --test firebase/academic-repair-unit.test.cjs firebase/founder-services.test.cjs firebase/installation-license.test.cjs firebase/reset-reliability.test.cjs firebase/migration-preview.test.cjs firebase/interface.test.cjs firebase/bundled-auth-regression.test.cjs firebase/passcode-vault.test.cjs firebase/release-update.test.cjs tools/staff-role-guardrails.test.cjs
cmp firebase/account-service/session-close.js founder/web/session-close.js
python3 firebase/browser-smoke.py
(
  cd firebase
  npm_config_engine_strict=true npm install --no-save --no-package-lock --no-audit --no-fund firebase@10.14.1 @firebase/rules-unit-testing@3.0.4 firebase-admin@14.5.1
  npx --yes firebase-tools@14.27.0 emulators:exec --project demo-edupulse --only auth,database 'node academic-repair.test.cjs && node fees.test.cjs && node admin-deletion.test.cjs && node staff-role-change.test.cjs && node account-lifecycle.test.cjs'
)
# Only tracked source must remain unchanged; npm and emulator output is disposable.
git diff --exit-code
git diff --cached --exit-code
GRADLE="$HOME/Tools/gradle-8.13/bin/gradle"
VENDOR="$HOME/Tools/edupulse-vendor-cache"
SDK="$ANDROID_HOME/build-tools/36.0.0"
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
test -x "$JAVA_HOME/bin/java"
test -x "$GRADLE"
test -x "$SDK/apksigner"
for edition in School Founder; do
  founder=false
  package=com.monotheistmw.edupulse
  assets=app/src/main/assets
  if [[ "$edition" == Founder ]]; then
    founder=true
    package=com.monotheistmw.edupulse.founder
    assets=founder/web
  fi
  "$GRADLE" --offline --no-daemon --max-workers=1 -Dorg.gradle.jvmargs="-Xmx1536m -Dfile.encoding=UTF-8" --console=plain :app:clean "-PedupulseFounder=$founder"
  mkdir -p app/build/generated/uiVendorAssets/ui-vendor
  if [[ -d "$VENDOR" ]]; then
    cp -R "$VENDOR/." app/build/generated/uiVendorAssets/ui-vendor/
  fi
  # Fetch missing or stale UI files using Gradle's pinned URLs and SHA-256 checks.
  "$GRADLE" --no-daemon --max-workers=1 -Dorg.gradle.jvmargs="-Xmx1536m -Dfile.encoding=UTF-8" --console=plain :app:prepareUiVendor "-PedupulseFounder=$founder"
  "$GRADLE" --offline --no-daemon --max-workers=1 -Dorg.gradle.jvmargs="-Xmx1536m -Dfile.encoding=UTF-8" --console=plain :app:assembleDebug "-PedupulseFounder=$founder"
  apk="$OUT/EduPulse-$edition-3.2.14-debug.apk"
  cp app/build/outputs/apk/debug/app-debug.apk "$apk"
  "$SDK/aapt" dump badging "$apk" > "$OUT/$edition-metadata.txt"
  grep -F "package: name='$package' versionCode='26' versionName='3.2.14'" "$OUT/$edition-metadata.txt"
  "$SDK/apksigner" verify --verbose "$apk"
  unzip -p "$apk" assets/index.html | cmp - "$assets/index.html"
  if [[ "$edition" == Founder ]]; then
    unzip -p "$apk" assets/workspace/index.html | cmp - app/src/main/assets/index.html
    unzip -p "$apk" assets/session-close.js | cmp - founder/web/session-close.js
  fi
done
(cd "$OUT" && sha256sum ./*.apk > SHA256SUMS.txt && sha256sum -c SHA256SUMS.txt)
echo 'PRIVATE AUTOMATED CHECKS PASSED. APKs use production configuration; do not install for isolated QA or distribute. Hosted authenticated QA, physical acceptance, production synchronization, and signing remain separate gates.'
