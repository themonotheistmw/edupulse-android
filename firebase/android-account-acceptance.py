"""Run real School and Founder form handlers against disposable Auth and Database emulators."""
import json
import os
from pathlib import Path
import subprocess
import time
import urllib.request
import xml.etree.ElementTree as ET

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


admin = sign_up("admin.qa01.sample@edupulse.app")
founder = sign_up("founder@example.test")
request("http://127.0.0.1:9000/.json?ns=demo-edupulse", {
    "founders": {founder: True},
    "user_roles": {admin: {"role": "admin", "schoolId": "QA-01", "displayName": "Sample"}},
    "schools_platform_v1": {"schools": {"QA-01": {"name": "QA School", "status": "Active"}}}
}, "PUT", {"Authorization": "Bearer owner"})
for port in ("9000", "9099"):
    run("adb", "reverse", "tcp:" + port, "tcp:" + port)

# Permit cleartext only to the two local emulator services in these temporary builds.
manifest = ROOT / "app/src/main/AndroidManifest.xml"
manifest.write_text(manifest.read_text().replace('android:usesCleartextTraffic="false"',
                                                'android:networkSecurityConfig="@xml/qa_loopback"'))
(ROOT / "app/src/main/res/xml/qa_loopback.xml").write_text(
    '<network-security-config><base-config cleartextTrafficPermitted="false"/>'
    '<domain-config cleartextTrafficPermitted="true"><domain>127.0.0.1</domain></domain-config></network-security-config>')
school_dir = ROOT / "app/src/main/assets"
secondary = school_dir / "school-accounts.js"
secondary.write_text(secondary.read_text().replace("    const targetAuth = secondary.auth();",
    "    secondary.database().useEmulator('127.0.0.1',9000);\n    secondary.auth().useEmulator('http://127.0.0.1:9099');\n    const targetAuth = secondary.auth();"))
common = """
const waitFor = async (find) => {
  for(let i=0;i<180;i++){ const result=find(); if(result)return result; await new Promise(r=>setTimeout(r,250)); }
  throw Error('Expected signed-in screen did not appear');
};
const el = selector => document.querySelector(selector);
"""
drivers = {
    "School": """
el('#loginSchoolCode').value='QA-01'; el('#loginTeacherName').value='Sample';
el('#loginPasscode').value='763591'; el('#btnSignIn').click();
(await waitFor(()=>el('[data-admin-tile="campus:logins"]'))).click();
const form = await waitFor(()=>el('[data-issue-login]'));
form.elements.identifier.value='QA Teacher'; form.elements.pin.value='764829'; form.querySelector('button').click();
await waitFor(()=>el('[data-staff-logins]')?.textContent.includes('teacher.qa01.qateacher@edupulse.app'));
""",
    "Founder": """
el('#founderEmail').value='founder@example.test'; el('#founderPassword').value='763591'; el('#btnLoginSubmit').click();
await waitFor(()=>state.userRoles && Object.values(state.userRoles).some(x=>x.loginEmail==='teacher.qa01.qateacher@edupulse.app'));
el('[data-tab="roles"]').click();
await waitFor(()=>Array.from(document.querySelectorAll('tbody tr')).some(row=>row.textContent.includes('teacher.qa01.qateacher@edupulse.app') && row.textContent.includes('QA-01')));
"""}
for edition, path in (("School", school_dir/"index.html"), ("Founder", ROOT/"founder/web/index.html")):
    html = path.read_text()
    start = html.index('const firebaseConfig =')
    end = html.index('};', start) + 2
    html = html[:start] + """const firebaseConfig={apiKey:'demo',projectId:'demo-edupulse',
        authDomain:'demo-edupulse.firebaseapp.com',databaseURL:'https://demo-edupulse.firebaseio.com'};""" + html[end:]
    anchor = 'const db = getDatabase(app);'
    assert html.count(anchor) == 1
    html = html.replace(anchor, anchor + "\nauth.useEmulator('http://127.0.0.1:9099'); db.useEmulator('127.0.0.1',9000);")
    driver = "<script>(async()=>{" + common + drivers[edition] + """
      const marker=document.createElement('button');marker.textContent='QA account verification passed';
      marker.style='position:fixed;top:0;left:0;z-index:2147483647';document.body.append(marker);
    })().catch(e=>console.error('QA acceptance failed',e.message));</script>"""
    path.write_text(html.replace('</body>',driver+'</body>'))
    run("gradle", ":app:assembleDebug", "-PedupulseFounder="+str(edition=="Founder").lower())
    apk = ROOT/"app/build/outputs/apk/debug/app-debug.apk"
    run("adb","install","-r",str(apk))
    package = "com.monotheistmw.edupulse" + (".founder" if edition=="Founder" else "")
    run("adb","shell","monkey","-p",package,"1")
    deadline = time.monotonic()+120
    while time.monotonic()<deadline:
        try:
            run("adb","shell","uiautomator","dump","/sdcard/acceptance.xml")
            tree=ET.fromstring(run("adb","shell","cat","/sdcard/acceptance.xml"))
            if any(node.get("package")==package and "QA account verification passed" in
                   (node.get("text"),node.get("content-desc")) for node in tree.iter("node")):
                print(edition+" signed-in flow passed.",flush=True)
                break
        except (ET.ParseError, subprocess.CalledProcessError):
            pass
        time.sleep(2)
    else:
        raise RuntimeError(edition+" did not complete its signed-in flow")
