#!/usr/bin/env bash
set -euo pipefail
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
export ANDROID_AVD_HOME="$(mktemp -d "$RUNNER_TEMP/edupulse3215-avd.XXXXXX")"
export ANDROID_SERIAL=emulator-5582
tag=default
if [[ "$API" == 36 ]]; then tag=google_apis; fi
test -s "$ANDROID_HOME/system-images/android-$API/$tag/x86_64/system.img"
if ss -ltnH | awk '{print $4}' | grep -Eq ':(5582|5583)$'; then echo 'Reserved emulator port busy'; exit 1; fi
for edition in School Founder; do
  (cd "$APK_DIR" && sha256sum -c "$edition-SHA256.txt")
  test "$(cat "$APK_DIR/$edition-source.txt")" = 09b8f9759d40a5f025166bc755faf9e2447e2bd7
  "$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --print-certs "$APK_DIR/EduPulse-$edition-3.2.15.apk" | grep -F 'certificate SHA-256 digest: ed7ee812fe0b040304b114f915507fde6b09d8112630552dffc249fe3bd7885f'
done
avdmanager create avd -n edupulse3215 -k "system-images;android-$API;$tag;x86_64" <<<no
config="$ANDROID_AVD_HOME/edupulse3215.avd/config.ini"
sed -i '/^hw.lcd.\(width\|height\|density\) *=/d' "$config"
printf '%s\n' 'hw.lcd.width=480' 'hw.lcd.height=800' 'hw.lcd.density=160' >> "$config"
free -h
emulator -avd edupulse3215 -port 5582 -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect -cores 2 -memory 1536 > "$ANDROID_AVD_HOME/emulator.log" 2>&1 &
pid=$!
trap 'tail -30 "$ANDROID_AVD_HOME/emulator.log"; kill "$pid" 2>/dev/null || true; wait "$pid" || true; rm -rf -- "$ANDROID_AVD_HOME"' EXIT
timeout 1200 bash -c 'until [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" == 1 ]]; do sleep 5; done'
test "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" = "$API"
adb shell input keyevent 82
adb shell svc wifi disable
adb shell svc data disable
for edition in School Founder; do
  pkg=com.monotheistmw.edupulse
  if [[ "$edition" == Founder ]]; then pkg="$pkg.founder"; fi
  timeout 180 adb install "$APK_DIR/EduPulse-$edition-3.2.15.apk"
  adb shell am start -W -n "$pkg/com.monotheistmw.edupulse.MainActivity" | tee "$ANDROID_AVD_HOME/$edition-start.txt"
  grep -F 'Status: ok' "$ANDROID_AVD_HOME/$edition-start.txt"
  sleep 8
  adb shell pidof "$pkg"
  adb shell uiautomator dump /sdcard/edupulse-login.xml
  adb shell cat /sdcard/edupulse-login.xml > "$ANDROID_AVD_HOME/$edition-ui.xml"
  python3 - "$ANDROID_AVD_HOME/$edition-ui.xml" "$edition" "$pkg" <<'PY'
import sys,xml.etree.ElementTree as E
path,edition,pkg=sys.argv[1:]
labels={node.get(k,'').strip().casefold() for node in E.parse(path).iter('node') if node.get('package')==pkg for k in ('text','content-desc')}
required=['school code','administrator name','teacher','parent / student'] if edition=='School' else ['founder email']
assert all(x in labels for x in required), 'Expected login labels missing'
print(edition+' login accessibility labels verified')
PY
  adb shell am force-stop "$pkg"
done
echo "PASS API $API exact signed offline login launch; authenticated functionality is a separate gate."
