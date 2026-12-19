# Offline Android checks for build 49630168748

Use Bash with JDK 17, SDK 36, Build Tools 36.0.0, Python 3, Node and zip. Set ANDROID_HOME, JAVA_HOME and EDUPULSE_APK_DIR. Put both original build-labelled installers in that directory. Run `bash tools/android-qa-3215/build.sh` to create OfflineCheck2.apk locally. The temporary test key is discarded. Never publish the result.

The package org.edupulse.isolatedcheck contains School and Founder interfaces from the digest-checked APKs in an isolated WebView. It has no network permission, no Firebase credentials and a synthetic in-memory database. Run it in portrait on a disposable Android test device. The script drives itself and ignores touches. Check logcat tag EDUQA for **both** School PASS and Founder PASS, and inspect ERROR, FAIL, WEB and REJECTION lines separately. An overall Robo pass only means that the crawler did not report a fatal failure. Read keyboard visibility, PNG preparation, viewport overflow and timings separately. The page timing includes a fixed 200 ms wait. Java heap use excludes renderer memory.

The roster, login and database events are fixtures. This does not test Firebase authentication, live permissions, actual WhatsApp delivery, native printing, GPS or the production Android bridge.
