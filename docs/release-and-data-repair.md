# EduPulse release and data repair

## Containment

Keep this repository private. Old tags, distributed APKs, detached public forks and downloaded copies can still contain earlier bundled data. Ask school management to review who may have received it and handle the exposure. Keep database backups in restricted storage. Rotate the old founder, school and individual PINs that may have been exposed. Retire old APKs from distribution.

## Audit the live roster

Make a fresh private export of the Firebase `schools_platform_v1` node. Run the following against that local file:

```sh
node scripts/audit-student-ids.cjs /path/to/private-backup.json
```

The script prints counts only and does not connect to Firebase. A duplicate internal ID can already point to a shared attendance, marks or homework entry. Use school records to identify its owner before reassigning an ID. If a shared entry cannot be attributed confidently, reconcile it manually. Preserve the original Firebase student keys, fees and parent PINs. Test the mapping and references against a staging copy and back up production before applying it.

## Authenticate Firebase access before distribution

The legacy app reads the school data needed for PIN sign-in before it establishes an authenticated identity. Moving the bundled data out of the app does not change that architecture. Inspect the existing Realtime Database rules without posting any credentials. If the records are publicly accessible, restrict access promptly and plan for interruption to legacy app sync while access is repaired.

Introduce Firebase Authentication for individually identified accounts. Store school and role membership in rules-protected records or server-managed claims. Scope the database layout and rules so owners, school admins, teachers and parents can only use the records each role needs. Staff need school-scoped operations and parents need access to their assigned student only. Keep credentials out of readable school records, and move any PIN exchange to a trusted, rate-limited backend. Verify with test accounts and deny cross-school and unauthenticated access before deploying. Carefully coordinate the rules cutover with the updated clients.

## Android release

Use the original signing key for the APK already installed on phones. The previous workflow generated a new key on each run. Find the original key and compare its certificate to the current APK with `apksigner verify --print-certs app-release.apk`. For GitHub Actions, configure `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` as repository secrets and `ANDROID_SIGNING_CERT_SHA256` as a repository variable. If the original key is unavailable, a new key cannot install an in-place update of the sideloaded build. Plan the transition before asking users to uninstall.

Before distribution, verify staging sign-in by role, a manual admission save, rejection of a duplicate admission number, and the corresponding parent’s access with their own PIN. Run the workflow manually on main for artifacts and install the signed APK over the existing release on a test phone. Host the clean APK separately if a public download is needed.
