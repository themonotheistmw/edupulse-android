const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Play School flavor targets API 36 without changing legacy APK target', () => {
  const gradle = read('app/build.gradle');
  assert.match(gradle, /compileSdk\s+36/);
  assert.match(gradle, /targetSdk\s+playEdition\s*\?\s*36\s*:\s*34/);
  assert.match(gradle, /if\s*\(founderEdition\s*&&\s*playEdition\)/);
  assert.match(read('build.gradle'), /com\.android\.application.*8\.12\.0/);
});

test('Play workflow builds only signed School AAB and checks established certificate', () => {
  const yaml = read('.github/workflows/build-play-aab.yml');
  assert.match(yaml, /bundleRelease -PedupulseFounder=false -PedupulsePlay=true/);
  assert.match(yaml, /EDUPULSE_REINSTALL_CERT_SHA256/);
  assert.match(yaml, /jarsigner -verify/);
  assert.doesNotMatch(yaml, /assembleRelease/);
  assert.doesNotMatch(yaml, /gh release create/);
});

test('Public School app keeps Android backup, unsafe traffic and file access disabled', () => {
  const manifest = read('app/src/main/AndroidManifest.xml');
  const activity = read('app/src/main/java/com/monotheistmw/edupulse/MainActivity.java');
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(manifest, /android:enableOnBackInvokedCallback="false"/);
  assert.doesNotMatch(manifest, /ACCESS_BACKGROUND_LOCATION/);
  assert.match(activity, /setAllowFileAccess\(false\)/);
  assert.match(activity, /setAllowUniversalAccessFromFileURLs\(false\)/);
  assert.match(activity, /MIXED_CONTENT_NEVER_ALLOW/);
});

test('App includes privacy and account deletion links on login and signed-in screens', () => {
  const html = read('app/src/main/assets/index.html');
  const policy = 'https://themonotheistmw.github.io/edupulsedownload/privacy.html';
  const deleteLink = 'https://themonotheistmw.github.io/edupulsedownload/delete-account.html';
  assert.equal(html.split(policy).length - 1, 2);
  assert.equal(html.split(deleteLink).length - 1, 2);
  assert.match(html, /Location notice:.*precise GPS position/);
  assert.match(html, /Location is not collected in the background/);
  assert.match(html, /navigator\.geolocation\.getCurrentPosition/);
});

test('Deletion page includes public request path and explains retention', () => {
  const html = read('website/delete-account.html');
  assert.match(html, /mailto:mhwani61@gmail\.com\?subject=EduPulse%20account%20deletion%20request/);
  assert.match(html, /without having the app installed or signing in/);
  assert.match(html, /legally required audit or attendance records/);
  assert.match(read('website/privacy.html'), /delete-account\.html/);
});
