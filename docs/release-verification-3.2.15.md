# EduPulse School and Founder 3.2.15

**Production backends updated · direct-install build 49630168748 · version code 27 · 19 December 2026 IST**

## Production rollout on 19 December 2026

This entry supersedes the earlier deployment holds and service snapshots below. The owner authorized both backend updates and requested the signed pair for direct distribution. The School APK is the package for school users. The Founder APK is for the owner only. No public release, download-site change or Play submission was made.

- Render [production deployment](https://dashboard.render.com/web/srv-dc97e949v7es739fn0ng/deploys/dep-dcj28qmc6qcc73a3fkn0) went live at 12:00:33 IST on [af69d9f](https://github.com/themonotheistmw/edupulse-android/commit/af69d9f7b3bcac638c457d76672bf3c83dad5c1c). All 18 account-service files matched the checked QA source. The existing free plan and manual deployment setting were retained. Both /health and /installationHealth returned HTTP 204. GET requests to beginInstallation, finishInstallation, resetSchoolPin, migrateSchool and restoreMissingSchool returned the expected HTTP 405. These responses confirm routing only. Previous live revision [d1f0ade](https://github.com/themonotheistmw/edupulse-android/commit/d1f0adefbd7e73f4941fc6558a77549da206e1d1).
- The [production Realtime Database rules](https://console.firebase.google.com/project/edupulse-mw/database/edupulse-mw-default-rtdb/rules) were compared with the archived baseline before publication. After reload all 274,400 bytes matched [the tested file](https://github.com/themonotheistmw/edupulse-android/blob/40beb63e25ce705c5cc49a3cb21948ec30ad8c27/firebase/database.rules.json), SHA-256 `e1f1ed2b442afb005e92fd10d321cd24eeaf11db5141b4285d272a7b25f3b548`. Previous rules [e2112d8](https://github.com/themonotheistmw/edupulse-android/blob/e2112d8b2b5a67cc58133fec9b26a1d285ddeccb/firebase/database.rules.json), SHA-256 `a6924fb43fb6c685e1c41da6e8bc18fd2622113598f8e767d9d45509d63da036`. Any rollback must account for new-format transactions.
- All 14 post-publication Rules Playground reads behaved as expected. Teacher access covered the restricted roster, own academic receipts, attendance and marks. Payments and full profiles were denied. Administrator access covered payments, students, own academic receipts and the receipt counter. Parents could read the school name but could not read school-wide profiles, payments or teacher rosters.
- Regression checks passed 107/107, including 47 interface checks separately rerun on the delivery files. Android signatures and package digests matched. No accounts, student records, licences or fee data were edited. No migration, restore or enrollment flags were changed.

**Rollout guidance.** Keep offline work synced and update all fee-entry devices before taking payments. Old clients lack the new receipt indexes and can have writes rejected. Use an in-place update on existing devices. Confirm sign-in and the first normal saves before broad rollout. The read-only checks did not perform any live financial or academic transaction. Native GPS, printing, external sharing, keyboard consistency and Play approval remain unverified.

## Earlier verification history

The [corrected source](https://github.com/themonotheistmw/edupulse-android/commit/40beb63e25ce705c5cc49a3cb21948ec30ad8c27) fixes the School sign-in footer that displayed 3.2.13. The [private build](https://github.com/themonotheistmw/edupulse-android/actions/runs/49630168748/job/152848769525) produced both direct-install APKs with the original signing certificate. Both target API 34. The Android jobs in that run failed independently of the successful build.

## 19 December 2026 IST · private verification update

**Keep public distribution and production deployment on hold.** The original signed pair remains unchanged. Android Build Tools 36.0.0 verified APK v2/v3 signatures and zipalign -P 16 for both. The School login footer on this QA branch now matches the signed build. There was no change to the release binaries.

### Additional Android evidence

The [five-device QA run](https://console.firebase.google.com/project/edupulse-pin-reset-qa/testlab/histories/bh.8f1311764943e698/matrices/4692684874992996273) used [an isolated WebView harness](https://github.com/themonotheistmw/edupulse-android/tree/e760f04c732aeb7dfb28449fe21177b9b0253a20/tools/android-qa-3215) with no network permissions. Its SHA-256 was `61d9f7ab090cef4382f2c4334a7c86fe74af44e75924e7af64dcedf49041f699`. It loads the two verified app interfaces, with synthetic in-memory authentication, database and share callbacks. Each device log contained two School and two Founder pass markers with no internal error or failure markers. The initial Pixel 5 harness incorrectly injected test scripts into print templates. Its crawler pass is excluded. The corrected builder checks all 23 scripts before packaging.

| Device log | Android | Width in CSS pixels | Roster page 2 elapsed | Keyboard observed |
| --- | --- | ---: | --- | --- |
| [ARM phone](https://console.firebase.google.com/project/edupulse-pin-reset-qa/testlab/histories/bh.8f1311764943e698/matrices/4692684874992996273/executions/bs.2f75dc6fb9fe130f/logs) | 14 | 412 | 212–213 ms | Both runs |
| [ARM phone](https://console.firebase.google.com/project/edupulse-pin-reset-qa/testlab/histories/bh.8f1311764943e698/matrices/4692684874992996273/executions/bs.83118dfd80f685ed/logs) | 15 | 412 | 224–245 ms | One of two |
| [ARM phone](https://console.firebase.google.com/project/edupulse-pin-reset-qa/testlab/histories/bh.8f1311764943e698/matrices/4692684874992996273/executions/bs.4f16dc74b1ff5dcf/logs) | 16 | 412 | 211–214 ms | Both runs |
| [Samsung Galaxy A06](https://console.firebase.google.com/project/edupulse-pin-reset-qa/testlab/histories/bh.8f1311764943e698/matrices/4692684874992996273/executions/bs.d7633488121c335d/logs) | 15 | 384 | 432–537 ms | One of two |
| [Google Pixel 8](https://console.firebase.google.com/project/edupulse-pin-reset-qa/testlab/histories/bh.8f1311764943e698/matrices/4692684874992996273/executions/bs.20606cd8c0eebb6c/logs) | 16 | 411 | 238–242 ms | Both runs |

The page timings include a fixed 200 ms wait and are indicative only. No horizontal overflow was measured on the sampled screens. All four School dashboards, Founder overview, logout, 1,500-student pagination, parent scope, two offline attendance meetings with 50 students each, homework reconnect and PNG generation were exercised. No external message was sent. Focus and keyboard visibility do not establish reliable text entry. Check Android 15 on the release activity. Real Firebase sign-in, GPS, native printing, external sharing, renderer recovery under memory pressure and Play acceptance remain open.

### Migration and restoration

The expanded suite passed 107 checks, none skipped, including the 47 packaged-interface cases. The [new recovery test](https://github.com/themonotheistmw/edupulse-android/blob/e760f04c732aeb7dfb28449fe21177b9b0253a20/firebase/founder-services.test.cjs) exercised money and roster migration, encrypted export, decrypt and missing-school restore for 1,500 synthetic records using in-memory service adapters. It verified both attendance indexes, original receipts, exact paise amounts, restricted teacher profiles, history retention and rejection of orphan role links and repeated restore. Restored access remained paused, expired, enrollment closed and previously approved installations removed. This does not verify the hosted recovery endpoint or enable any service flags.

### Firebase Rules Playground

The proposed rules were copied from the corrected private GitHub source and checked against the complete candidate digest below before simulation. Only simulated requests were made. Both drafts were discarded and the exact original QA fingerprint was rechecked after each session. The [QA rollback snapshot](https://github.com/themonotheistmw/edupulse-android/blob/83c8e5b1c08e962e65573c410bd5384a9e923583/docs/qa-rollback/edupulse-pin-reset-qa-936968a5.rules.json) has SHA-256 `936968a52ec7368183320855dd201b3ec7bdead0fce52d87b978f0e81c1d5103`. It differs from the candidate at receipt allocation, numbers, cancellations, recovery and other role conditions.

- Of 13 baseline scenarios, anonymous payment reads were denied. A fictional authenticated identity could read its own role. The other seven reads and four sample writes were denied as expected.
- Eighteen additional reads simulated the existing QA teacher and administrator identities. Both could read their own academic receipts and neither could read another account's receipts. The teacher could read school name, attendance, marks and the roster flag. Full profiles, payment records, payroll and cross-school roster reads were denied. The administrator could read own-school profiles and payments but neither at another school.
- Both roster reads were denied. At inspection the QA-01 school contained only name, status and audit logs. The candidate requires an enabled roster for the assigned teacher. Verify this positive case with a synthetic pupil and restricted roster before rollout. No production records belong in this fixture.

## Release decision on 18 December 2026 IST

Both signed apps passed all six Firebase Test Lab configurations. Keep build 49630168748 private. Do not replace the current distribution, install these packages over a working school installation or submit a Play release.

**The production rules cannot support ordinary staff saving attendance and marks in this build.** The packaged client reads `academicReceipts/{actor}/{id}` before it submits a register or marks. The live rules have no match for this path and the broader schools grant is restricted to Founder accounts. The 3.2.15 candidate adds scoped access. This conclusion comes from the published rules and client code. No live write was attempted.

### Cloud device results

[School matrix](https://console.firebase.google.com/project/edupulse-mw/testlab/histories/bh.dea53085109dd4a0/matrices/7231960764992176728) and [Founder matrix](https://console.firebase.google.com/project/edupulse-mw/testlab/histories/bh.51a7d4e2979036d5/matrices/5735650803460045788) used the signed APKs from the same private build. The files supplied to Test Lab and the two saved installers have identical SHA-256 digests per edition.

| Device | Android | School | Founder |
| --- | --- | --- | --- |
| Virtual Medium Phone, ARM | 14, API 34 | Passed | Passed |
| Virtual Medium Phone, ARM | 15, API 35 | Passed | Passed |
| Virtual Medium Phone, ARM | 16, API 36 | Passed | Passed |
| Virtual Medium Phone, ARM, 16 KB pages | 16, API 36 | Passed | Passed |
| Physical Samsung Galaxy A06 | 15, API 35 | Passed | Passed |
| Physical Google Pixel 8 | 16, API 36 | Passed | Passed |

The [additional automatic School run on a Pixel 5](https://console.firebase.google.com/project/edupulse-mw/testlab/histories/bh.dea53085109dd4a0/matrices/7548300528232016272) passed on Android 11, API 30. It is excluded from the 12 runs above.

- Firebase Robo exercised startup and available sign-in controls. Coverage varied from two actions in seven seconds on the School Galaxy A06 to 73 actions on the School Pixel 8 and 51 on the Founder Pixel 8. Some passes reached the five-minute exploration limit. No production credentials were provided.
- The Android 15 virtual [School log](https://console.firebase.google.com/project/edupulse-mw/testlab/histories/bh.dea53085109dd4a0/matrices/7231960764992176728/executions/bs.8d8256fee40dbe1d) and [Founder log](https://console.firebase.google.com/project/edupulse-mw/testlab/histories/bh.51a7d4e2979036d5/matrices/5735650803460045788/executions/bs.3fc4360d73230f58) both identify `com.google.android.apps.safetyhub` as the unresponsive process. Both tests passed.
- The 16 KB virtual runs reported minor accessibility findings. School had five touch target and seven contrast findings. Founder had five touch target and six contrast findings. Screenshots and video were unavailable for attribution to specific controls. Device status, event logs and action counts were readable.

### Private installer verification

The original build archive SHA-256 is `b55d5493b5369935bae600e837bdac30475d05b78db94caa6160865ac7e25604`. Both APKs passed signing scheme v2 and v3 verification, signing certificate and content digest checks, ZIP integrity checks and packaged application asset comparisons. A changed byte caused verification to fail in each edition. Only the filenames changed for private delivery.

The [expanded package suite](https://github.com/themonotheistmw/edupulse-android/blob/9640593a07d0122893321685cc3ed0b758539608/tools/packaged-3215.cjs) passed **47 of 47** checks on both the original filename pair and the saved pair with a 64 MiB Node old-space limit. This includes the previous 25 package checks and 22 new checks. Do not add 47 to the earlier 84. The new checks use simulated Firebase, storage, DOM and Android interfaces.

- The four School roles and Founder opened their dashboards with synthetic identities. Tests cover disconnected sessions, teacher roster and parent read scope, sign-out cleanup, delayed callbacks, access removal, expired licences and paused schools.
- Both attendance meetings and a homework diary synchronized once after reconnecting. Changed academic years and conflicts preserved the queued copies. Previously confirmed receipts did not cause duplicate writes.
- Simulated installation approval, revocation, pending review, mismatched school claims, voluntary enrollment and service unavailability behaved as expected. The simulated signatures test client behavior only.
- The 1,500-record pagination checks ran under the Node heap limit. Device memory pressure and rendering performance still need measurement.

### Production comparison and outstanding acceptance

On 18 December the active Render service still ran [d1f0ade](https://github.com/themonotheistmw/edupulse-android/commit/d1f0adefbd7e73f4941fc6558a77549da206e1d1). QA ran [09b8f97](https://github.com/themonotheistmw/edupulse-android/commit/09b8f9759d40a5f025166bc755faf9e2447e2bd7). All 18 reviewed service files matched between QA, the [staged revision](https://github.com/themonotheistmw/edupulse-android/commit/af69d9f7b3bcac638c457d76672bf3c83dad5c1c) and the candidate. The production service lacks the candidate's installation health route. The published Firebase rules still matched the 3.2.13 fingerprint listed below. Read-only inventory again showed one active licensed school, three school role records, one Founder, four Authentication accounts, money schema 2, a restricted teacher roster and matching student and roster keys. Preserve these accounts and records. No production deployment, reset, migration, rules publication or public download change was performed.

Remaining work requires an isolated Android build connected to QA for authenticated sessions, keyboard handling, offline recovery, GPS, printing, WhatsApp handoff and memory pressure with a large roster. Validate migration, restore and licence behavior before a coordinated production rollout and post-deployment verification. The separately packaged School Play bundle still requires signing, policy review, Data safety and deletion verification. The direct-install 16 KB runs do not clear the Play bundle. Founder remains private.

## Current packages

| Package | SHA-256 | Verification |
| --- | --- | --- |
| `EduPulse-School-3.2.15-build49630168748.apk` | `3f952780288c880499ce63ae011cfed38082910f1eb6253a0e525e353bdcc3e5` | Signed, private |
| `EduPulse-Founder-3.2.15-build49630168748.apk` | `6412db586ffde176b990512e3db281e4cddb140cad8fbdda5694818859b0fd93` | Signed, private |
| [School Play bundle](https://github.com/themonotheistmw/edupulse-android/actions/runs/50132974325/job/154584959054) | `2e378b76293ce839f768241ca488a30493321c311fe9b5d39bf5f9b2f457af0e` | Unsigned, private, target API 36 |

The two direct-install APKs use the certificate with SHA-256 `ed7ee812fe0b040304b114f915507fde6b09d8112630552dffc249fe3bd7885f`. All three package digests matched their build outputs. The School interface in the APK, the Founder workspace and the Play bundle matched byte for byte. The [Play-only code](https://github.com/themonotheistmw/edupulse-android/commit/a1781b1b521cb84641294d6ae88fb632aecfca71) suppresses external updates and adds a privacy and deletion request link. Its packaged script passed the fixture check. Store submission, policy review and the operational deletion process remain open.

## Earlier checks and self-hosted attempts on 18 December

| Check | Result |
| --- | --- |
| Regression suite | 84 passed, zero skipped. Includes the original 54 checks, five roster checks and 25 simulated application checks. |
| Browser checks | Both the signed build and the Play audit passed the four-role browser fixture on the Dell, covering both attendance meetings, fee reversals, parent navigation and diary drafts. The separate local rerun could not start because the Chromium executable was missing. |
| [Signed package tests](https://github.com/themonotheistmw/edupulse-android/blob/a133dfa80bc268df929f32fdbaa700329592887f/tools/packaged-3215.cjs) | The same 25 application checks passed against the downloaded pair. Three additional tests exercise all School role selections and validation, offline School sign-in recovery, and Founder form recovery. A modified copy of School was rejected by the package digest check. |
| [Android 14](https://github.com/themonotheistmw/edupulse-android/actions/runs/50132322348/job/154582697432) | Signatures and School installation passed. The emulator reported an unresponsive System UI before app launch. |
| [Android 15](https://github.com/themonotheistmw/edupulse-android/actions/runs/50132322348/job/154582697301) | Signatures and School installation passed. Android reported unresponsive System UI, Settings and system processes before app launch. |
| [Android 16](https://github.com/themonotheistmw/edupulse-android/actions/runs/50132322348/job/154582696726) | Signatures and School installation passed. System UI stopped responding before launch. |
| [Android 14 and 15 retries](https://github.com/themonotheistmw/edupulse-android/actions/runs/50141534320) | Android 14 reached the framework checks and then a Bluetooth system crash blocked launch. Android 15 lost offline isolation before installation. The [updated workflow](https://github.com/themonotheistmw/edupulse-android/commit/0c4e141b47988d0f377ec148678e656dc8611ce1) selects Wait only for specific OS dialogs on the isolated emulator before launch. It requires two fresh Settings checks, a successful cold launch, login controls and keyboard input. |
| [Android 14 and 16 follow-up](https://github.com/themonotheistmw/edupulse-android/actions/runs/50148378811) | Both self-hosted checks failed before app launch. The later cloud runs above established launch coverage for both versions. |
| [Android 15 follow-up](https://github.com/themonotheistmw/edupulse-android/actions/runs/50150972513) | The self-hosted check failed. No archived log establishing the cause was available. Both Android 15 cloud profiles later passed for both apps. |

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

To repeat the 47 package checks, place the two labelled APKs or the original build pair in a single folder. Set `EDUPULSE_APK_DIR` to that folder and run from [the updated evidence revision](https://github.com/themonotheistmw/edupulse-android/tree/9640593a07d0122893321685cc3ed0b758539608). The script prefers the labelled APKs and verifies the exact digests before evaluation.

```bash
env -u EDUPULSE_3215_SOURCE node --max-old-space-size=64 --test tools/packaged-3215.cjs
```

## Earlier APK digests for 5c62d40 only

| Edition | Digest |
| --- | --- |
| School | `7b94a7b6e087c34c3131769beefb9e55373d59e8b8f3c89c7e626d63ab58d898` |
| Founder | `0a027fab0e446360135aa76eb98921ed11943468dab7f80771686ee9d5e20149` |

The earlier APKs are superseded and remain private.
