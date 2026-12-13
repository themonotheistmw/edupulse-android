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
  test "$(cat "$APK_DIR/$edition-source.txt")" = "$(git rev-parse HEAD)"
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
timeout 2400 bash -c 'until [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" == 1 ]]; do sleep 5; done'
test "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" = "$API"
adb shell input keyevent 82
# The default tablet image can omit the telephony service entirely.
adb shell cmd connectivity airplane-mode enable
adb shell svc wifi disable
offline=false
for attempt in {1..30}; do
  mode=$(adb shell cmd connectivity airplane-mode | tr -d '\r')
  routes=$(adb shell ip route show table all)
  if [[ "$mode" == enabled ]] && ! grep -Eq '^default ' <<<"$routes"; then
    offline=true
    break
  fi
  sleep 2
done
if [[ "$offline" != true ]]; then echo "Cannot verify emulator isolation"; exit 1; fi
echo "Emulator API $API offline"

for edition in School Founder; do
  pkg=com.monotheistmw.edupulse
  if [[ "$edition" == Founder ]]; then pkg="$pkg.founder"; fi
  timeout 300 adb install "$APK_DIR/EduPulse-$edition-3.2.15.apk"
  adb shell am start -W -n "$pkg/com.monotheistmw.edupulse.MainActivity" | tee "$ANDROID_AVD_HOME/$edition-start.txt"
  grep -F 'Status: ok' "$ANDROID_AVD_HOME/$edition-start.txt"
  ready=false
  for attempt in {1..20}; do
    sleep 4
    adb shell pidof "$pkg" >/dev/null
    adb shell rm -f /sdcard/edupulse-login.xml
    if ! timeout 25 adb shell uiautomator dump /sdcard/edupulse-login.xml >/dev/null; then continue; fi
    if ! adb shell cat /sdcard/edupulse-login.xml > "$ANDROID_AVD_HOME/$edition-ui.xml"; then continue; fi
    if python3 - "$ANDROID_AVD_HOME/$edition-ui.xml" "$edition" "$pkg" <<'PY'
import sys,xml.etree.ElementTree as E
path,edition,pkg=sys.argv[1:]
labels={node.get(k,'').strip().casefold() for node in E.parse(path).iter('node') if node.get('package')==pkg for k in ('text','content-desc')}
required=['school code','administrator name','teacher','parent / student'] if edition=='School' else ['founder email']
if not all(x in labels for x in required): sys.exit(1)
print(edition+' login accessibility labels verified')
PY
    then ready=true; break; fi
  done
  if [[ "$ready" != true ]]; then echo "$edition login screen incomplete"; exit 1; fi
  adb shell dumpsys meminfo "$pkg" | grep -E 'TOTAL PSS:|TOTAL RSS:' || true
  adb shell dumpsys gfxinfo "$pkg" | grep -E 'Total frames rendered:|Janky frames:' || true
  adb shell am force-stop "$pkg"
done
echo "PASS API $API exact signed offline login launch; authenticated functionality is a separate gate."
