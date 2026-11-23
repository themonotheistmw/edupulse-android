#!/usr/bin/env bash
set -euo pipefail

reference=${1:?Supply the distributed v1.4.0 APK}
expected=e6c8759314e6f25702659eb5cd3c398d40202c63efed4bf618bc06d3047b4020
printf '%s  %s\n' "$expected" "$reference" | sha256sum --check --status

signer=$(find "${ANDROID_HOME:?}/build-tools" -type f -name apksigner | sort -V | tail -1)
certificates() {
  local report digests
  report=$("$signer" verify --print-certs "$1") || return 1
  digests=$(sed -nE 's/^(V[0-9.]+ )?Signer[ #:].*certificate SHA-256 digest: ([[:xdigit:]]{64})$/\2/p' <<<"$report" | sort -u)
  if [[ -z "$digests" ]]; then
    printf 'Unexpected apksigner output:\n%s\n' "$report" >&2
    return 1
  fi
  printf '%s\n' "$digests"
}

original=$(certificates "$reference")
printf 'EduPulse v1.4.0 signer SHA-256: %s\n' "$original"
if [[ $# -eq 2 ]]; then
  update=$(certificates "$2")
  if [[ "$update" != "$original" ]]; then
    echo 'Update rejected: signing certificate differs from the installed release.' >&2
    exit 1
  fi
fi
