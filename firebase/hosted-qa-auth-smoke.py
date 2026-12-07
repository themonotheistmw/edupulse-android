#!/usr/bin/env python3
"""Authenticated hosted smoke check; QA-only, existing free resources, no secret output."""
import base64, hashlib, json, secrets, subprocess, tempfile, time, urllib.request, urllib.error
from pathlib import Path

PROJECT = "edupulse-pin-reset-qa"
DB = "https://edupulse-pin-reset-qa-default-rtdb.asia-southeast1.firebasedatabase.app"
API = "https://identitytoolkit.googleapis.com/v1"
MGMT = "https://firebase.googleapis.com/v1beta1"
HOST = "https://edupulse-pin-reset-qa.onrender.com"
token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
admin = {"Authorization":"Bearer "+token,"x-goog-user-project":PROJECT}

def call(url, method="GET", data=None, headers=None, expected=200):
    h = {"Content-Type":"application/json", **(headers or {})}
    req=urllib.request.Request(url, headers=h, method=method,
        data=None if data is None else json.dumps(data).encode())
    try:
        with urllib.request.urlopen(req,timeout=90) as resp:
            status, raw = resp.status, resp.read()
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read()
    if status != expected:
        raise RuntimeError(method+" "+url.split("?")[0]+" returned "+str(status)+"; expected "+str(expected))
    if status >= 400 or not raw:
        return None
    return json.loads(raw)

def db(path,method="GET",data=None):
    return call(DB+"/"+path+".json",method,data,admin)

def check(ok, message):
    if not ok:
        raise RuntimeError(message)

apps=call(MGMT+"/projects/"+PROJECT+"/webApps",headers=admin).get("apps",[])
key=None
for app in apps:
    name=app.get("name","")
    if not name.startswith("projects/") or "/webApps/" not in name:
        continue
    config=call(MGMT+"/"+name+"/config",headers=admin)
    if config.get("projectId")==PROJECT and config.get("apiKey"):
        key=config["apiKey"]; break
if not key:
    raise SystemExit("STOP: No existing QA Firebase web app key. No data modified; do not enable billing.")
suffix=secrets.token_hex(12)
uid="epqa_"+suffix
school="QA"+suffix.upper()
email="teacher."+school.lower()+".synthetic@edupulse.app"
password=secrets.token_urlsafe(24)
base="schools_platform_v1/schools/"+school
paths=[base,"user_roles/"+uid,"installation_challenges/"+uid,"installation_request_cooldowns/"+uid]
check(all(db(p) is None for p in paths),"QA fixture collision")
check(db("founders/"+uid) is None,"Unexpected Founder identity")
created=False
touched=False
cleanup_errors=[]
try:
    created=True
    user=call(API+"/accounts:signUp?key="+key,"POST",
        {"targetProjectId":PROJECT,"localId":uid,"email":email,"password":password},admin)
    check(user.get("localId")==uid,"Account ID mismatch")
    touched=True
    db("", "PATCH", {base:{"code":school,"name":"Temporary synthetic QA school","status":"Active",
        "installationEnforced":True,"licenseExpiresAt":int(time.time()*1000)+3600000},
        "user_roles/"+uid:{"schoolId":school,"role":"teacher","loginEmail":email,"displayName":"Synthetic QA"}})
    auth=call(API+"/accounts:signInWithPassword?key="+key,"POST",
        {"email":email,"password":password,"returnSecureToken":True})
    check(auth.get("localId")==uid,"Sign-in account mismatch")
    def jwt_payload(value):
        part=value.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(part+"="*((-len(part))%4)))
    check(jwt_payload(auth["idToken"]).get("aud")==PROJECT,"Token is not for QA")
    headers={"Authorization":"Bearer "+auth["idToken"]}
    def hosted(route,payload,expected=200):
        result=call(HOST+"/"+route,"POST",payload,headers,expected)
        print("PASS",route,expected,flush=True)
        return result
    for route,body in [("closeSchoolSession",{}),("deleteSchoolAdmin",{"requestId":suffix}),
        ("recoverSchoolAdminDeletion",{"requestId":suffix})]:
        hosted(route,body,403)
    with tempfile.TemporaryDirectory() as temp:
        private=Path(temp)/"private.pem"
        subprocess.run(["openssl","ecparam","-name","prime256v1","-genkey","-noout","-out",str(private)],check=True,capture_output=True)
        public=subprocess.check_output(["openssl","pkey","-in",str(private),"-pubout","-outform","DER"],stderr=subprocess.DEVNULL)
        public_key=base64.b64encode(public).decode()
        ident=hashlib.sha256(public).hexdigest()
        req={"schoolId":school,"publicKey":public_key}
        hosted("beginInstallation",{**req,"schoolId":"OTHER"+suffix},403)
        pending=hosted("beginInstallation",req)
        check(pending.get("status")=="pending" and pending.get("installationId")==ident,"Unapproved installation was not pending")
        db(base+"/licensedInstallations/"+ident,"PUT",{"enabled":True,"publicKey":public_key,"expiresAt":int(time.time()*1000)+600000})
        challenge=hosted("beginInstallation",req)
        check(challenge.get("status")=="challenge","Expected challenge")
        proof={**req,"challenge":challenge["challenge"]}
        hosted("finishInstallation",{**proof,"signature":"AAAA"},403)
        sig=subprocess.check_output(["openssl","dgst","-sha256","-sign",str(private)],input=("EduPulse-install-v1:"+proof["challenge"]).encode())
        proof["signature"]=base64.b64encode(sig).decode()
        result=hosted("finishInstallation",proof)
        minted=call(API+"/accounts:signInWithCustomToken?key="+key,"POST",{"token":result["customToken"],"returnSecureToken":True})
        claims=jwt_payload(minted["idToken"])
        check(claims.get("aud")==PROJECT and claims.get("sub")==uid and claims.get("edupulseInstallationId")==ident and claims.get("edupulseInstallationSchool")==school,"Custom token claims mismatch")
        print("PASS QA custom-token exchange and installation claims")
        hosted("finishInstallation",proof,403)
        db(base+"/licensedInstallations/"+ident+"/enabled","PUT",False)
        check(hosted("beginInstallation",req).get("status")=="pending","Revoked installation was accepted")
        print("PASS revoked installation cannot obtain a fresh challenge")
finally:
    if touched:
        try:
            db("","PATCH",{p:None for p in paths})
            check(all(db(p) is None for p in paths),"Fixture cleanup incomplete")
        except Exception as e:
            cleanup_errors.append("database cleanup "+str(e))
    if created:
        try:
            call(API+"/projects/"+PROJECT+"/accounts:delete","POST",{"localId":uid},admin)
        except Exception as e:
            cleanup_errors.append("account cleanup "+str(e))
    if cleanup_errors:
        raise RuntimeError("QA cleanup needs attention for "+uid+" / "+school+": "+"; ".join(cleanup_errors))
    print("QA fixture cleaned; production untouched.")
print("AUTHENTICATED QA INSTALLATION AND ROLE CHECKS PASSED")
