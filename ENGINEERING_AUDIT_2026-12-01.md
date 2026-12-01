# EduPulse — Independent Engineering Review, Phase 1

**Reviewed:** 1 December 2026 (IST)  
**Source baseline:** `themonotheistmw/edupulse-android` commit `daede70852df386d6c0c9a88be1bf365ea3b1417` (`security/play-readiness`)  
**Scope:** School WebView/Android host, Founder web portal, Firebase Realtime Database rules, automated tests, and Play build workflow  
**Method:** Read-only source inspection and local offline tests. No production Firebase reads or writes, no APK deployment, no changes to `main`.

## Executive assessment

The applications have useful safeguards (school/role-scoped Firebase rules, restricted file access, no cleartext HTTP, atomic fee posting and guarded duplicate actions) and significant automated regression coverage. Nevertheless, **production security and Google Play approval are not certified**. The following findings are separated into demonstrated defects, architectural risks, and verification gaps. No confirmed data breach was found in this limited review.

## Confirmed findings and prioritized risks

### AUD-01 — High: secondary audit-log writes can fail without blocking completed operations

**Status:** Reproduced with an isolated failure injection; no production incident observed.

- `app/src/main/assets/index.html`: `writeAudit(action, target, details)` catches every write error without reporting or propagating it. Mutating handlers (including receipt creation and fee changes) invoke the audit write after committing the operation.
- `founder/web/index.html`: `writeAudit(schoolCode, action, target, details, required = false)` also performs a separate audit write and by default returns after showing a warning on failure. This permits a completed school change without a corresponding entry in `auditLogs`.
- **Reproduction:** Stub `push` to reject with a simulated network error and call the School `writeAudit` function. The returned promise resolves despite the failed audit write.
- **Nuance:** The shared `fee-posting.js` receipt record itself includes `recordedBy` and `recordedAt`. Thus this finding concerns the *secondary audit log*, not complete loss of financial provenance.
- **Remediation:** Design a server-enforced atomic audit event, or durable audit-outbox pattern for audited writes. Include actor identity, immutable event ID and idempotency. Add Firebase emulator tests for successful business operation with failed audit write, retries, and repeated submissions. Avoid simply throwing after committing a fee, because that could mislead staff into retrying a completed payment.

### AUD-02 — High-priority review: remotely loaded scripts execute alongside an Android JavaScript bridge

**Status:** Supply-chain risk; exploitability not demonstrated.

- `app/src/main/assets/index.html` and `founder/web/index.html` load Tailwind, Lucide, XLSX and Firebase JavaScript from external CDNs.
- `app/src/main/java/com/monotheistmw/edupulse/MainActivity.java` enables JavaScript and adds `AndroidBridge`, exposing file-save, sharing and print methods. The WebView disables file URL access and mixed content, which are positive controls.
- **Risk:** If a remote dependency is compromised, its code runs in the app page with the page's JavaScript privileges and can reach available bridge methods.
- **Remediation:** Bundle pinned, reviewed scripts locally; remove runtime Tailwind CDN compilation; enforce an appropriate Content Security Policy; minimize and explicitly authorize native bridge operations. Re-test all workflows and low-end-device performance. Do not casually block Firebase endpoints without functional tests.

### AUD-03 — Medium: large, persistent full-collection subscriptions may limit scalability

**Status:** Source-confirmed pattern; performance impact not benchmarked.

- `app/src/main/assets/index.html`, `subscribeSchool()`, uses real-time `onValue` listeners over complete school collections. The Admin role listens to students, attendance, marks, payments, ledgers, notices and numerous other modules even when a screen is not open.
- Parents receive more narrowly scoped student/class queries, which is an existing positive control.
- **Risk:** School workspaces with 1,000+ students and multiple academic years may download and re-render unnecessarily large datasets, especially on inexpensive Android devices.
- **Remediation:** Benchmark Firebase bytes, initial load time, memory and frame delays with realistic synthetic data. Introduce academic-year partitions, indexes, pagination and screen-scoped subscriptions where justified. Preserve live updates and existing data compatibility.

### AUD-04 — Medium: Google Play policy and device validation remain incomplete

**Status:** Submission blocker, not a demonstrated app exploit.

- The Play candidate compiled successfully with API 36 and produced a signed School-only AAB.
- No evidence yet of Play Console Data safety, Families/target-audience approval, reviewer demo access, Play internal testing, or physical API-36 device checks.
- `PLAY_STORE_READINESS.md` contains the detailed submission list. The Founder edition must remain private.

### AUD-05 — Low: documentation describes an older build configuration

**Status:** Confirmed documentation drift.

- `README.md` describes v3.2.8, Android SDK 34 and Gradle 8.7.
- `app/build.gradle` now identifies v3.2.9 and compiles with SDK 36; the Play build uses Gradle 8.13 and target API 36, while existing APK distribution deliberately retains target API 34 until verified.
- **Remediation:** Update README only after release procedures are validated, distinguishing direct-install APKs from Play Store AABs.

## Evidence and tests

| Check | Result |
|---|---|
| Firebase-directory offline regression tests (excluding emulator-only packages) | **242 passed** |
| `tools/*.test.cjs` and `founder/web/*.test.cjs` | **45 passed** |
| School and Founder startup/sign-in simulation | **Passed** |
| Simulated School audit-log network failure | **Failed audit write was swallowed (reproduced)** |
| Google Play School AAB workflow (commit above) | **Passed**, signed bundle uploaded |
| Full authenticated Firebase rule tests on this current local environment | **Not run**; required emulator packages absent |
| Deployed production Firebase rules and cross-school permissions | **Not verified** |
| Real-device Android 16 and Play pre-launch report | **Not verified** |
| Formal penetration test or independent security certification | **Not performed** |

## Next engineering sequence

1. **Audit logging integrity:** Design an atomic/idempotent audit strategy; add emulator tests with forced audit failures. Confirm no duplicate receipts or misleading success/failure UX before implementation.
2. **WebView dependency trust:** Inventory scripts, license constraints, supported versions, local bundling and bridge entry points. Implement controlled packaging and a CSP on a separate branch; test both editions and offline/slow startup.
3. **Production-rule parity:** Compare deployed Firebase rules to source using read-only authorized access; run cross-tenant/role tests exclusively in the emulator. Do not alter live school records.
4. **Scalability benchmark:** Generate synthetic school datasets and measure cold start, memory, listener reads, rerender behavior, and multi-user fee/attendance conflicts.
5. **UX and Google Play:** Test actual devices and complete Console disclosures. Only promote after explicit evidence and a verified build.

**Change control:** This Phase-1 report does not authorize applying experimental fixes to production, replacing signing keys, deleting data, or publicly distributing the Founder application.
