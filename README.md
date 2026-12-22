# EduPulse by Monotheist MW

**Final version: EduPulse 3.2.15 (27) · build 50592705474**

[Signed build record](https://github.com/themonotheistmw/edupulse-android/actions/runs/50592705474) · [Source revision](https://github.com/themonotheistmw/edupulse-android/tree/2a4cb86f586a896ac7c0857bf48baf8142c09a28)

Use the build number to identify this pair. Earlier builds also used version code 27. Keep Founder owner-only. The owner has designated 3.2.15 as final. Device acceptance results are not yet recorded here.

| APK | SHA-256 |
|---|---|
| EduPulse-School-3.2.15-50592705474.apk | `ae20d34f0a4eb8c8b040d677c472f1a0dfc04b0159348088c65810efa5ea1f06` |
| EduPulse-Founder-3.2.15-50592705474.apk | `0e2d32831863e57e07858118ef75b69d018e8120fcdfdafe16115f90a9e91857` |

This pair uses the Android wrapper from build 49630168748 and updated shared School HTML from the revision above. The signing job verified both v2 and v3 signatures. Release history and old QA branches are retained for traceability.

| App | Who uses it | Package |
| --- | --- | --- |
| EduPulse School | Administrators, accountants, teachers, students and parents | `com.monotheistmw.edupulse` |
| EduPulse Founder | The registered Founder, with the full school management portal | `com.monotheistmw.edupulse.founder` |

### Sign in

Open the School app, choose the role assigned by your school, and enter your school code and passcode. Teachers and accountants also enter their name. Students and parents enter the student's admission number. The Founder app uses its own email and password sign-in and checks the registered Founder UID.

The apps load their interfaces inside Android WebView and require internet access for Firebase and third-party scripts. Updates from the previous file-based WebView may require a fresh sign-in. If Android declines an update because of a signing mismatch, verify the installed version and signing certificate before removing the old app.

### Source and builds

The school interface lives in `app/src/main/assets/`. The Founder web interface in `founder/web/index.html` also serves as the Founder APK's bundled entry point. The release download and privacy page sources live in `website/`.

Use Gradle 8.13, JDK 17 and Android SDK 36 (including build-tools 36.0.0). Run `gradle :app:assembleRelease` for School or `gradle :app:assembleRelease -PedupulseFounder=true` for Founder. Both commands use the same output directory, so copy the first APK before building the second. GitHub Actions builds each edition separately, checks the packaged entry page and package identity, signs the APKs, and verifies the signing certificate.
