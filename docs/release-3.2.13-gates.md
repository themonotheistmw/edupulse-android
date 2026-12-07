# EduPulse 3.2.13 — private release verification

Source: 64fec92fdf4c1f09364d73bf45266f40c5abcccd (PR #33). Version 3.2.13 / 25 supersedes the unpublished 3.2.12 packages, preventing different binaries with the same version. No publication authorized until all release gates are met.

## Live isolated QA evidence, 2026-12-07
Render deployment dep-dcbdvm40916s73ek2ev0 on the free plan was independently confirmed live at exact source 64fec92fdf4c1f09364d73bf45266f40c5abcccd. Owner ran `firebase/hosted-qa-auth-smoke.py` from immutable commit 70a9ad6b6a4a1051a648e41e7056320ad870aaa3 in Cloud Shell. Reported PASS: three unauthorized Founder routes, foreign-school installation, pending installation, challenge, invalid signature rejection, valid proof, custom-token exchange with correct claims, replay rejection, revocation and scoped cleanup. This is a live installation acceptance result, not an exhaustive backend test. No production writes or billing changes.

## Source verification
Exact-source CI: 47867923608 (build, Android 34/36 acceptance, login and rules), 47867923779 (dependency provenance), 47867923549 (signer), 47867923589 (offline/rules). Require all to conclude success on this SHA before signing. Require independent final review and address release-blocking findings. Do not treat absence of reviews as approval.

## Remaining gates
QA deployment of exact database rules and authenticated roster/financial access checks; positive Founder administration flows; physical-device acceptance; final signed package integrity; clean production deployment, health and inventory verification; privacy/Play compliance and free-tier capacity caveats. No synthetic production data. Preserve original Founder and signing key. No paid services or billing upgrade. New schools must initialize privacy and integer-paise mode. No migration of non-existent legacy school records is required. Free-tier hosting may sleep or hit quotas; do not claim unlimited capacity or complete offline-first behavior.
