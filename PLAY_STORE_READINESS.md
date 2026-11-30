# EduPulse School — Google Play readiness audit (1 December 2026)

**Status: candidate build only — NOT Play approved or production-certified.**

The intended Play package is `com.monotheistmw.edupulse` (School). `com.monotheistmw.edupulse.founder` must remain privately distributed and must not be included in the public AAB. No production records or Firebase rules are changed by these Play-build preparations.

## Implemented in the isolated candidate

| Item | Status | Evidence / caveat |
|---|---|---|
| Android 16 target (API 36) | Candidate configured | `gradle :app:bundleRelease -PedupulsePlay=true -PedupulseFounder=false`; legacy APK target stays 34 pending compatibility verification |
| Android App Bundle | Candidate workflow | `.github/workflows/build-play-aab.yml`, uploads **School AAB** only, never publishes to Play automatically |
| Stable Play upload signing identity | Build verification | Uses the established keystore secret and validates certificate fingerprint before build; Play App Signing enrollment is a separate Console action |
| Privacy policy discoverable in app | Added | Login screen and signed-in header; public Pages deployment and content accuracy require manual verification |
| Account deletion requests | Added | Login screen, signed-in footer, public deletion-request page; request is handled by email and school identity verification, not automatically |
| Staff precise location disclosure | Added | Explicit notice before user-initiated GPS check-in, explaining stored data, recipients, and background behavior |
| Storage & transport defaults | Already present | Cleartext HTTP blocked, `allowBackup=false`, dangerous WebView file URL access blocked; these are controls, not a security guarantee |
| Android 16 Back compatibility | Temporary opt-out | Predictive Back opt-out preserves current `onBackPressed` behavior pending migration and device tests |

## Must be completed and verified before any public rollout

1. **Run, install and inspect the candidate:** The workflow must pass and produce a signed `.aab`; test it with Play internal testing or bundletool on Android 13–16, portrait/landscape and small/large screens. Check native Back, system bars, input focus, GPS permission denied/granted, CSV/PDF download and share, login, offline recovery and external links. `targetSdk=36` changes system behavior; a passing static test alone is insufficient.
2. **Publish and verify legal pages:** Ensure `https://themonotheistmw.github.io/edupulsedownload/privacy.html` and `/delete-account.html` are publicly accessible without login and describe actual processing and deletion handling. Public site uses a separate repository (`edupulsedownload`). No fabricated promises about legal compliance, retention durations, or deletion turnaround.
3. **Confirm role-based production security:** Audit currently deployed Firebase Realtime Database rules and actual authenticated access. Emulator tests cannot prove live rules, school scoping, cross-tenant isolation, or deletion authorization. Never insert or delete real student/staff records as part of the test.
4. **Harden third-party script delivery:** School and Founder HTML currently depend on remotely fetched Tailwind, Lucide, XLSX and Firebase scripts. Pin, bundle and test trusted versions locally, and apply a practical Content Security Policy compatible with Firebase before claiming high assurance. Review JavaScript bridge exposure. There is currently **no formal penetration test or independent certification**.
5. **Complete Play Console forms accurately:** App access (reviewer test account for each role; no real child data), Data safety (student/guardian identifiers, contacts, educational records, finance, staff precise location, account identifiers, purpose/retention/sharing), privacy policy URL, account deletion URL, content rating, ads declaration, permissions declaration, target audience/Families determination, contact details, and Play App Signing. Do not guess or submit a false Data safety answer.
6. **Children and parents:** The app supports K–8 students, including minors. Carefully decide whether children are direct intended users, then apply the appropriate Google Play Families policies and parental safeguards. "Parent / Student" sign-in alone is not an adequate audience determination.
7. **Review App experience:** Play's WebView, functionality, privacy and spam policies still apply. The bundled WebView must deliver distinctive useful app functionality and work reliably; test Play pre-launch report and resolve warnings.
8. **Developer account and publication:** Play Console registration, identity verification, account setup and any mandatory testing belong to the developer account owner. A new personal account may require a 12-tester/14-day closed test. Publication and final approval are controlled by Google, not by GitHub.

## Build candidate without wasting Actions minutes

The new workflow runs automatically only on pushes to `security/play-readiness`, and can be dispatched manually once registered on the default branch. It verifies the existing certificate fingerprint and produces a downloadable School-only `.aab`. It does **not** sign or publish the Founder edition and cannot submit directly to Play Console. Source branch and current public APK distribution remain separate until verified.

## Official requirements

- Target API: https://support.google.com/googleplay/android-developer/answer/11926878
- Android App Bundle: https://developer.android.com/guide/app-bundle
- Privacy / deletion: https://support.google.com/googleplay/android-developer/answer/10144311
- Data safety: https://support.google.com/googleplay/android-developer/answer/10787469
- App access: https://support.google.com/googleplay/android-developer/answer/9859455
- Android 16 behavior changes: https://developer.android.com/about/versions/16/behavior-changes-16
- 16 KB page size: https://developer.android.com/guide/practices/page-sizes
