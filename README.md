# EduPulse by Monotheist MW

EduPulse 3.2.8 includes two separately installable Android apps. Download the latest signed School and Founder APK artifacts from the [Build and sign EduPulse workflow](https://github.com/themonotheistmw/edupulse-android/actions/workflows/build-edupulse-v2.yml). Choose a completed test-branch build at the reviewed commit. This private repository requires GitHub access.

| App | Who uses it | Package |
| --- | --- | --- |
| EduPulse School | Administrators, accountants, teachers, students and parents | `com.monotheistmw.edupulse` |
| EduPulse Founder | The registered Founder, with the full school management portal | `com.monotheistmw.edupulse.founder` |

### Sign in

Open the School app, choose the assigned role, and enter the school code and passcode. Administrators, teachers and accountants enter the issued staff name or login email; parents enter the student's admission number. The Founder app uses its own email and password sign-in and checks the registered Founder UID. Staff roles cannot be switched merely by changing the database role: their Firebase Authentication login identity must be migrated through a verified recovery process.

The apps load their interfaces inside Android WebView and require internet access for Firebase and third-party scripts. Updates from the previous file-based WebView may require a fresh sign-in. If Android declines an update because of a signing mismatch, verify the installed version and signing certificate before removing the old app.

### Source and builds

The school interface lives in `app/src/main/assets/`. The Founder web interface in `founder/web/index.html` also serves as the Founder APK's bundled entry point. The release download and privacy page sources live in `website/`.

Use Gradle 8.7, JDK 17 and Android SDK 34. Run `gradle :app:assembleRelease` for School or `gradle :app:assembleRelease -PedupulseFounder=true` for Founder. Both commands use the same output directory, so copy the first APK before building the second. GitHub Actions builds each edition separately, checks the packaged entry page and package identity, signs the APKs, and verifies the signing certificate.
