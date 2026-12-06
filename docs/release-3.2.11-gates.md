# EduPulse 3.2.11 private release candidate

Source logic pinned to fbec6da5d2b837136edf1c8717f16b2f7102066a; application version bumped to 3.2.11 (23) for an unambiguous Android upgrade. This is a private signed candidate, not public release approval. The APKs use production endpoints by default; do not install against real school records before rollout validation.

## Automated package gates

- Exact source PR #32 runs 47695467708, 47695467709, 47695467712, 47695467705 must succeed.
- Original signer SHA-256, APK contents, package names and version must match. Verify both APK digests.
- Preserve separate School and Founder editions. Never distribute the Founder app to ordinary school staff or parents.

## Mandatory production rollout gates (not certified by packaging)

1. Independent review of the exact source; resolve release-blocking findings.
2. Stage the account service, RTDB rules and roster synchronizer on a disposable Firebase project. Verify actual API endpoints, auth claims, migration, payment precision, school isolation, reversals, expiry/revocation, deletion recovery, and year-end rollover. Use only synthetic pupils and accounts.
3. Take a verified restorable backup and reconcile existing financial records before activation. Retain legacy access until the new clients, rules and backend are tested together. Do not enable money/roster migration flags or installation enforcement blindly.
4. Real Android devices: budget phone and current API 36; original-signer upgrade; offline/process-kill/reconnect; marks, attendance, diary retry, all four login roles, receipt export/printing and WhatsApp; GPS consent/denial; Founder-only actions.
5. Approve a public privacy policy, Data safety, target audience/Families assessment, support and account-deletion process. The API 36 School AAB is a separate Play submission.
6. Only after the preceding checks, prepare shareable School APK/public download; distribute Founder APK solely to the owner. No public publish, merge or production migration is performed by this workflow.

## Known scope limits

Durable academic drafts and receipt/diary retries are not a complete offline-first database. Installation key possession is not hardware attestation. A server process crash before deletion reaches its durable recovery state can still need operator investigation. The live account service must be upgraded to the matched source before new Founder endpoints are usable. The private candidate is not evidence of physical device or Play approval.
