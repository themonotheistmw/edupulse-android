#!/usr/bin/env bash
# Run once from the owner's Cloud Shell. Re-running reuses the saved key.
set -euo pipefail
umask 077
repo=themonotheistmw/edupulse-android
dir="$HOME/.edupulse-signing"
mkdir -p "$dir"
exec 9>"$dir/setup.lock"
flock -n 9 || { echo 'Another signing setup is running.' >&2; exit 1; }
key="$dir/school-release.p12"
pass="$dir/store-password"
var=EDUPULSE_REINSTALL_CERT_SHA256
gh auth status >/dev/null
variables=$(gh variable list --repo "$repo" --json name,value)
registered=$(jq -r --arg var "$var" '.[] | select(.name==$var) | .value' <<<"$variables")
if [[ ! -e "$key" ]]; then
  [[ -z "$registered" ]] || { echo 'A release certificate is registered. Restore the matching keystore.' >&2; exit 1; }
  if [[ ! -s "$pass" ]]; then openssl rand -hex 32 > "$pass"; fi
  temp=$(mktemp -d "$dir/create.XXXXXX")
  trap 'rm -rf "$temp"' EXIT
  keytool -genkeypair -keystore "$temp/key.p12" -storetype PKCS12 -alias edupulse -keyalg RSA -keysize 3072 -validity 10000 -storepass:file "$pass" -dname 'CN=EduPulse, O=Monotheist MW'
  mv "$temp/key.p12" "$key"
fi
digest=$(keytool -exportcert -alias edupulse -keystore "$key" -storepass:file "$pass" | sha256sum | cut -d' ' -f1)
[[ -z "$registered" || "$registered" == "$digest" ]] || { echo 'Existing release certificate differs. Setup stopped.' >&2; exit 1; }
gh variable set "$var" --repo "$repo" --body "$digest"
base64 -w0 "$key" | gh secret set EDUPULSE_REINSTALL_KEY_BASE64 --repo "$repo"
tr -d '\n' < "$pass" | gh secret set EDUPULSE_REINSTALL_PASSWORD --repo "$repo"
echo 'EduPulse signing is configured. Keep the private files in ~/.edupulse-signing for future updates.'
