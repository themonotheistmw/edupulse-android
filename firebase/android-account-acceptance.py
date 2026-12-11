"""Run real School and Founder form handlers against disposable Auth and Database emulators."""
import atexit
import json
import os
from pathlib import Path
import subprocess
import time
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from queue import Queue, Empty
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
PROJECT = "demo-edupulse"
# Run only in a disposable CI checkout, against emulators on localhost.
assert os.environ.get("GITHUB_ACTIONS") == "true"
assert os.environ["FIREBASE_AUTH_EMULATOR_HOST"] == "127.0.0.1:9099"
assert os.environ["FIREBASE_DATABASE_EMULATOR_HOST"] == "127.0.0.1:9000"


def request(url, data, method, headers=None):
    req = urllib.request.Request(url, json.dumps(data).encode(), method=method,
                                headers={"Content-Type": "application/json", **(headers or {})})
    with urllib.request.urlopen(req, timeout=10) as response:
        return json.load(response)


def sign_up(email):
    return request("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo",
                   {"email": email, "password": "763591", "returnSecureToken": True}, "POST")["localId"]


def run(*args):
    return subprocess.check_output(args, text=True).strip()


# Install rules in the exact namespace addressed by both WebViews and the service.
request("http://127.0.0.1:9000/.settings/rules.json?ns=demo-edupulse",
        json.loads((ROOT/"firebase/database.rules.json").read_text()), "PUT", {"Authorization": "Bearer owner"})
admin = sign_up("admin.qa01.sample@edupulse.app")
founder = sign_up("founder@example.test")
request("http://127.0.0.1:9000/.json?ns=demo-edupulse", {
    "founders": {founder: True},
    "user_roles": {admin: {"role": "admin", "schoolId": "QA-01", "displayName": "Sample"}},
    "schools_platform_v1": {"appConfig":{"pinResetEnabled":True},"schools": {"QA-01": {"name": "QA School", "status": "Active"}}}
}, "PUT", {"Authorization": "Bearer owner"})
# Serve the same exported HTTPS handler locally. Only the test APK points here.
service = subprocess.Popen(["node", "server.cjs"], cwd=ROOT/"firebase/account-service",
    env={**os.environ, "GCLOUD_PROJECT":PROJECT, "HOST":"127.0.0.1", "PORT":"9091"})
atexit.register(service.terminate)
signals = Queue()
class ResultReceiver(BaseHTTPRequestHandler):
    def do_POST(self):
        message = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode()
        signals.put(message[:180])
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin","*")
        self.end_headers()
    def log_message(self,*args):
        pass
server = ThreadingHTTPServer(("127.0.0.1", 9085), ResultReceiver)
threading.Thread(target=server.serve_forever,daemon=True).start()
for port in ("9000", "9099", "9085", "9091"):
    run("adb", "reverse", "tcp:" + port, "tcp:" + port)

# Permit cleartext only to the two local emulator services in these temporary builds.
manifest = ROOT / "app/src/main/AndroidManifest.xml"
manifest.write_text(manifest.read_text().replace('android:usesCleartextTraffic="false"',
                                                'android:networkSecurityConfig="@xml/qa_loopback"'))
(ROOT / "app/src/main/res/xml/qa_loopback.xml").write_text(
    '<network-security-config><base-config cleartextTrafficPermitted="false"/>'
    '<domain-config cleartextTrafficPermitted="true"><domain>127.0.0.1</domain></domain-config></network-security-config>')
activity = ROOT/"app/src/main/java/com/monotheistmw/edupulse/MainActivity.java"
java = activity.read_text().replace('"https://appassets.androidplatform.net"', '"http://127.0.0.1"')
java = java.replace('new WebViewAssetLoader.Builder()', 'new WebViewAssetLoader.Builder().setDomain("127.0.0.1").setHttpAllowed(true)')
java = java.replace('"https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getEncodedAuthority())',
                    '"http".equals(uri.getScheme()) && "127.0.0.1".equals(uri.getEncodedAuthority())')
activity.write_text(java)
school_dir = ROOT / "app/src/main/assets"
secondary = school_dir / "school-accounts.js"
secondary.write_text(secondary.read_text().replace("    const targetAuth = secondary.auth();",
    "    secondary.database().useEmulator('127.0.0.1',9000);\n    secondary.auth().useEmulator('http://127.0.0.1:9099');\n    const targetAuth = secondary.auth();"))
common = """
const signal = value => fetch('http://127.0.0.1:9085/result',{method:'POST',body:value});
let stage='startup';
const waitFor = async (find) => {
  for(let i=0;i<240;i++){ const result=find(); if(result)return result; await new Promise(r=>setTimeout(r,250)); }
  throw Error('Timeout during '+stage+' '+(document.querySelector('#loginError,#loginErrorBox')?.textContent || '').slice(0,90));
};
const el = selector => document.querySelector(selector);
"""
drivers = {
    "School": """
stage='school sign-in'; await signal(stage);
if (el('#btnSignIn').type === 'button') throw Error('School sign-in libraries unavailable');
 el('#loginSchoolCode').value='QA-01'; el('#loginTeacherName').value='Sample';
el('#loginPasscode').value='763591'; el('#btnSignIn').click();
(await waitFor(()=>el('[data-admin-tile="campus:logins"]'))).click();
stage='issue form'; await signal(stage); const form = await waitFor(()=>el('[data-issue-login]'));
form.elements.identifier.value='QA Teacher'; form.elements.pin.value='764829'; form.querySelector('button').click();
stage='new school account'; await signal(stage); await waitFor(()=>el('[data-staff-logins]')?.textContent.includes('teacher.qa01.qateacher@edupulse.app'));
stage='reset forgotten PIN'; await signal(stage);
const resetForm=await waitFor(()=>el('form[data-reset-login]'));
resetForm.closest('details').open=true;
resetForm.elements.own.value='763591'; resetForm.elements.nextPin.value='718392'; resetForm.querySelector('button').click();
await waitFor(()=>{
  const result=resetForm.querySelector('[role=status]').textContent;
  if(result.includes('could not be confirmed')) throw Error('School reset form reported failure');
  return result.includes('PIN changed');
});
stage='teacher sign-in with new PIN'; await signal(stage);
const issuedUid=resetForm.dataset.resetLogin;
el('#btnSignOut').click();
await waitFor(()=>!state.user && !el('#loginScreen').classList.contains('hidden'));
el('[data-login-role="teacher"]').click();
el('#loginSchoolCode').value='QA-01'; el('#loginTeacherName').value='QA Teacher';
el('#loginPasscode').value='718392'; el('#btnSignIn').click();
await waitFor(()=>state.user?.uid===issuedUid && state.role==='teacher' && !el('#appShell').classList.contains('hidden') && el('[data-nav="attendance"]'));
stage='native back modal';
openModal('modalDoc');
await waitFor(()=>!el('#modalDoc').classList.contains('hidden'));
if(document.activeElement instanceof HTMLElement) document.activeElement.blur();
await signal('native back modal');
await waitFor(()=>el('#modalDoc').classList.contains('hidden'));
await signal('verified teacher '+issuedUid);
""",
    "Founder": """
stage='founder sign-in'; await signal(stage);
if (el('#btnLoginSubmit').type === 'button') throw Error('Founder sign-in libraries unavailable');
 el('#founderEmail').value='founder@example.test'; el('#founderPassword').value='763591'; el('#btnLoginSubmit').click();
await waitFor(()=>state.userRoles?.[EXPECTED_TEACHER_UID]?.loginEmail==='teacher.qa01.qateacher@edupulse.app');
el('[data-tab="roles"]').click();
await waitFor(()=>Array.from(document.querySelectorAll('tbody tr')).some(row=>row.textContent.includes('teacher.qa01.qateacher@edupulse.app') && row.textContent.includes('QA-01')));
"""}
teacher_uid = None
for edition, path in (("School", school_dir/"index.html"), ("Founder", ROOT/"founder/web/index.html")):
    html = path.read_text()
    start = html.index('const firebaseConfig =')
    end = html.index('};', start) + 2
    html = html[:start] + """const firebaseConfig={apiKey:'demo',projectId:'demo-edupulse',
        authDomain:'demo-edupulse.firebaseapp.com',databaseURL:'https://demo-edupulse.firebaseio.com'};""" + html[end:]
    html = html.replace('https://edupulse-pin-reset.onrender.com/resetSchoolPin',
                        'http://127.0.0.1:9091/resetSchoolPin')
    anchor = 'const db = getDatabase(app);' 
    assert html.count(anchor) == 1
    html = html.replace(anchor, anchor + "\nauth.useEmulator('http://127.0.0.1:9099'); db.useEmulator('127.0.0.1',9000);")
    if edition == "Founder":
        assert teacher_uid, "School did not verify the issued account"
        drivers[edition] = drivers[edition].replace("EXPECTED_TEACHER_UID", json.dumps(teacher_uid))
    driver = "<script>(async()=>{" + common + drivers[edition] + """
      await signal('passed');
    })().catch(e=>fetch('http://127.0.0.1:9085/result',{method:'POST',body:'failed '+e.message}));</script>"""
    before, closing, after = html.rpartition('</body>')
    assert closing and before.endswith('\n')
    instrumented = before + driver + closing + after
    assert instrumented.count(driver) == 1
    path.write_text(instrumented)
    play_test = edition == "School" and os.environ.get("EDUPULSE_TEST_API") == "36"
    run("gradle", ":app:assembleDebug", "-PedupulseFounder="+str(edition=="Founder").lower(), "-PedupulsePlay="+str(play_test).lower())
    apk = ROOT/"app/build/outputs/apk/debug/app-debug.apk"
    run("adb","install","-r",str(apk))
    package = "com.monotheistmw.edupulse" + (".founder" if edition=="Founder" else "")
    run("adb","shell","am","force-stop",package)
    launched = run("adb","shell","am","start","-W","-n",package+"/com.monotheistmw.edupulse.MainActivity")
    print(edition, "launch:", launched, flush=True)
    if "Error:" in launched or "Status: ok" not in launched:
        raise RuntimeError(edition+" launch failed")
    message = "no signal"
    deadline = time.monotonic()+360
    while time.monotonic()<deadline:
        try:
            message = signals.get(timeout=max(1,deadline-time.monotonic()))
        except Empty:
            break
        if edition == "School" and message == "native back modal":
            run("adb", "shell", "input", "keyevent", "KEYCODE_BACK")
            continue
        if edition == "School" and message.startswith("verified teacher "):
            teacher_uid = message.split()[-1]
            continue
        print(edition, message, flush=True)
        if message == 'passed':
            break
        if message.startswith('failed'):
            raise RuntimeError(edition+' '+message)
    if message != 'passed':
        print(run("adb","shell","dumpsys","activity","activities")[-5000:], flush=True)
        raise RuntimeError(edition+' did not complete its signed-in flow; last stage: '+message)
identity=request('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',
                 {'email':'teacher.qa01.qateacher@edupulse.app','password':'718392','returnSecureToken':True},'POST')
assert identity.get('localId') == teacher_uid, 'New PIN did not retain teacher identity'
try:
    request('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',
            {'email':'teacher.qa01.qateacher@edupulse.app','password':'764829','returnSecureToken':True},'POST')
except urllib.error.HTTPError as exc:
    assert exc.code == 400, 'Unexpected old PIN sign-in response'
    error = json.load(exc).get('error', {}).get('message', '')
    assert error.split(' : ')[0] in ('INVALID_PASSWORD', 'INVALID_LOGIN_CREDENTIALS'), 'Old PIN rejection was not a credential error'
else:
    raise AssertionError('Old PIN remained valid after reset')
print('Old PIN rejected; new PIN retained teacher identity', flush=True)
server.shutdown()
