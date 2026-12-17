# EduPulse School and Founder 3.2.15

**Distribution on hold · 18 December 2026 IST · version code 27**

The [corrected source](https://github.com/themonotheistmw/edupulse-android/commit/40beb63e25ce705c5cc49a3cb21948ec30ad8c27) fixes the School sign-in footer that displayed 3.2.13. The [private build](https://github.com/themonotheistmw/edupulse-android/actions/runs/49630168748/job/152848769525) produced both direct-install APKs with the original signing certificate. Both target API 34. The Android jobs in that run failed independently of the successful build.

## Current packages

| Package | SHA-256 | Verification |
| --- | --- | --- |
| School APK | `3f952780288c880499ce63ae011cfed38082910f1eb6253a0e525e353bdcc3e5` | Signed, private |
| Founder APK | `6412db586ffde176b990512e3db281e4cddb140cad8fbdda5694818859b0fd93` | Signed, private |
| [School Play bundle](https://github.com/themonotheistmw/edupulse-android/actions/runs/50132974325/job/154584959054) | `2e378b76293ce839f768241ca488a30493321c311fe9b5d39bf5f9b2f457af0e` | Unsigned, private, target API 36 |

The two direct-install APKs use the certificate with SHA-256 `ed7ee812fe0b040304b114f915507fde6b09d8112630552dffc249fe3bd7885f`. All three package digests matched their build outputs. The School interface in the APK, the Founder workspace and the Play bundle matched byte for byte. The [Play-only code](https://github.com/themonotheistmw/edupulse-android/commit/a1781b1b521cb84641294d6ae88fb632aecfca71) suppresses external updates and adds a privacy and deletion request link. Its packaged script passed the fixture check. Store submission, policy review and the operational deletion process remain open.

## Verification on 18 December

| Check | Result |
| --- | --- |
| Regression suite | 84 passed, zero skipped. Includes the original 54 checks, five roster checks and 25 simulated application checks. |
| Browser checks | Both the signed build and the Play audit passed the four-role browser fixture on the Dell, covering both attendance meetings, fee reversals, parent navigation and diary drafts. The separate local rerun could not start because the Chromium executable was missing. |
| [Signed package tests](https://github.com/themonotheistmw/edupulse-android/blob/a133dfa80bc268df929f32fdbaa700329592887f/tools/packaged-3215.cjs) | The same 25 application checks passed against the downloaded pair. Three additional tests exercise all School role selections and validation, offline School sign-in recovery, and Founder form recovery. A modified copy of School was rejected by the package digest check. |
| [Android 14](https://github.com/themonotheistmw/edupulse-android/actions/runs/50132322348/job/154582697432) | Signatures and School installation passed. The emulator reported an unresponsive System UI before app launch. |
| [Android 15](https://github.com/themonotheistmw/edupulse-android/actions/runs/50132322348/job/154582697301) | Signatures and School installation passed. Android reported unresponsive System UI, Settings and system processes before app launch. |
| [Android 16](https://github.com/themonotheistmw/edupulse-android/actions/runs/50132322348/job/154582696726) | Signatures and School installation passed. System UI stopped responding before launch. |
| [Android 14 and 15 retries](https://github.com/themonotheistmw/edupulse-android/actions/runs/50141534320) | Android 14 reached the framework checks and then a Bluetooth system crash blocked launch. Android 15 lost offline isolation before installation. The [updated workflow](https://github.com/themonotheistmw/edupulse-android/commit/0c4e141b47988d0f377ec148678e656dc8611ce1) selects Wait only for specific OS dialogs on the isolated emulator before launch. It requires two fresh Settings checks, a successful cold launch, login controls and keyboard input. |
| [Android 14 and 16 follow-up](https://github.com/themonotheistmw/edupulse-android/actions/runs/50148378811) | The emulator disables its Bluetooth radio during setup and checks for EduPulse crashes and unresponsive processes. See the linked jobs for live outcomes. |
| [Android 15 follow-up](https://github.com/themonotheistmw/edupulse-android/actions/runs/50150972513) | Four consecutive offline checks must pass before installation. Loss of isolation after installation fails the job. See the linked job for its result. |

The application tests simulate Firebase, the document and device APIs. They do not establish Android acceptance. Verify authenticated Android 14, 15 and 16 operation, keyboard, GPS, printing, sharing, memory pressure and offline recovery before release. Keep the signed pair private. No production deployment or public download update was made during this review.

## Earlier signed pair

The paired build uses the application code at [5c62d40](https://github.com/themonotheistmw/edupulse-android/commit/5c62d4091a48980cd871cc92e139cd1c1c67143b). Both apps contain the School login form fix. The form stays active during unrelated data changes and clears on an account change. This revision also checks for stale receipts before output.

### Earlier verification

| Check | Result |
| --- | --- |
| [Paired build](https://github.com/themonotheistmw/edupulse-android/actions/runs/49356092244) | Both original-key signatures, package IDs, assets and bundled source verified. All 54 automated tests passed. |
| [School and Founder account flow](https://github.com/themonotheistmw/edupulse-android/actions/runs/49356555919) | The administrator issued a teacher account and reset its PIN. The new PIN retained the same identity, the old PIN failed and Founder displayed the teacher. |
| [Isolated account service](https://github.com/themonotheistmw/edupulse-android/actions/runs/49360240440) | 1,500 synthetic student records passed paise conversion and recovery checks. Device enrollment, signed challenge, claims, replay rejection and revocation passed. |
| [Packaged workspace tests](https://github.com/themonotheistmw/edupulse-android/blob/ea18fd06c4789cad440523a286d725ced2e0a5c0/tools/packaged-3215.cjs) | 11 cases per edition passed using the earlier signed APKs. Covered consent and delayed GPS callbacks, homework sharing, receipt revalidation, and 30 pages of 50 synthetic student records. These tests simulate the device, DOM and network. |
| [Android 14 launch](https://github.com/themonotheistmw/edupulse-android/actions/runs/49362006803) | Installation succeeded. School startup timed out after 17.1 seconds. Founder launch was not verified. |
| [Android 16 launch](https://github.com/themonotheistmw/edupulse-android/actions/runs/49357449334) | The emulator booted and setup exited with code 255 before launch verification. |

## Deployment snapshot from 16 December

The [staged backend](https://github.com/themonotheistmw/edupulse-android/commit/af69d9f7b3bcac638c457d76672bf3c83dad5c1c) contains only the account service changes. At that check, the free production Render service ran d1f0ade. Its installation health endpoint returned 404 while QA returned 204. The live Firebase inventory and rules comparison below were read-only. Confirm Android acceptance and rollout compatibility before changing production. Preserve all records and accounts. Keep published downloads unchanged. Direct APKs target API 34. Google Play packaging and policy acceptance are separate and still open.

## Firebase verification on 16 December 2026 IST

Firebase showed one active school, three role records, one Founder entry and four Authentication accounts. The school has an unexpired licence, money schema 2 and a restricted teacher roster. The student and roster key sets matched. All seven fields in the existing roster record were permitted and none were financial. The school has existing data. Preserve it and do not perform a reset. No installation enforcement flag was visible on this existing school. Do not force enrollment or change access as part of verification.

| Rules | SHA-256 of the complete text |
| --- | --- |
| [Live baseline, matched byte for byte to 3.2.13](https://github.com/themonotheistmw/edupulse-android/blob/e2112d8b2b5a67cc58133fec9b26a1d285ddeccb/firebase/database.rules.json) | `a6924fb43fb6c685e1c41da6e8bc18fd2622113598f8e767d9d45509d63da036` |
| [Tested 3.2.15 rules](https://github.com/themonotheistmw/edupulse-android/blob/40beb63e25ce705c5cc49a3cb21948ec30ad8c27/firebase/database.rules.json) | `e1f1ed2b442afb005e92fd10d321cd24eeaf11db5141b4285d272a7b25f3b548` |

The live rules differ in role and school permissions. The 3.2.15 file adds rules for academic receipts, session and promotion fields, receipt allocation, fee cancellations and recovery. Recheck the published fingerprint before any update. The archived live file is the recovery reference for this snapshot. No rules were published.

### Roster compatibility on the free plan

The [Firebase emulator checks](https://github.com/themonotheistmw/edupulse-android/actions/runs/49149389494/job/151209361090) ran the identical 3.2.15 rules and fee test files. The checks accepted paired updates and rejected unmatched edits, access from another school and financial fields in the teacher roster. The [five local roster tests](https://github.com/themonotheistmw/edupulse-android/blob/0078d1ce820e54abddc3745dfd8811a524ceb0c7/tools/roster-3215.cjs) verified both clients’ update maps and the service’s year-end projection with 1,500 synthetic profiles. This covers writes that update both paths together. A separate Cloud Functions trigger is unavailable on this Firebase Spark project. Keep flags for unverified migration, restore and asynchronous synchronization disabled.

## Repeat the local checks

To repeat the 84 checks, run from the corrected source checkout with the two verification scripts from [the evidence branch](https://github.com/themonotheistmw/edupulse-android/tree/a133dfa80bc268df929f32fdbaa700329592887f/tools) copied into its tools directory.

```bash
EDUPULSE_3215_SOURCE=. node --test firebase/academic-repair-unit.test.cjs firebase/founder-services.test.cjs firebase/installation-license.test.cjs firebase/reset-reliability.test.cjs firebase/migration-preview.test.cjs firebase/interface.test.cjs firebase/bundled-auth-regression.test.cjs firebase/passcode-vault.test.cjs firebase/release-update.test.cjs tools/staff-role-guardrails.test.cjs tools/packaged-3215.cjs tools/roster-3215.cjs
```

To test the downloaded pair, extract both APKs into one folder and set `EDUPULSE_APK_DIR` to that folder before running the following command from the evidence branch.

```bash
env -u EDUPULSE_3215_SOURCE node --test tools/packaged-3215.cjs
```

## Earlier APK digests for 5c62d40 only

| Edition | Digest |
| --- | --- |
| School | `7b94a7b6e087c34c3131769beefb9e55373d59e8b8f3c89c7e626d63ab58d898` |
| Founder | `0a027fab0e446360135aa76eb98921ed11943468dab7f80771686ee9d5e20149` |

The earlier APKs are superseded and remain private.
