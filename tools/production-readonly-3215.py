"""Read-only production evidence. Never print personal records or OAuth token."""
import json, os, urllib.request, urllib.parse, urllib.error, pathlib, sys
token=os.environ["READ_TOKEN"]
base="https://edupulse-mw-default-rtdb.asia-southeast1.firebasedatabase.app"
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"Authorization":"Bearer "+token}),timeout=30) as response:
        return json.load(response)
def attempt(name, fn):
    try: return fn()
    except urllib.error.HTTPError as e: print(name+" unavailable: HTTP "+str(e.code)); return None
    except Exception as e: print(name+" unavailable: "+type(e).__name__); return None
def shallow(path):
    x=get(base+"/"+path+".json?shallow=true")
    return set(x or {})
rules=attempt("RTDB rules",lambda:get(base+"/.settings/rules.json"))
candidate=json.loads(pathlib.Path("firebase/database.rules.json").read_text())
match=rules==candidate if rules is not None else None
print("Candidate rules match live:",match)
schools=attempt("School inventory",lambda:shallow("schools_platform_v1/schools"))
roles=attempt("Role inventory",lambda:shallow("user_roles"))
founders=attempt("Founder inventory",lambda:get(base+"/founders.json"))
def count_auth():
    ids=set(); page=None
    while True:
        params={"maxResults":1000}
        if page: params["nextPageToken"]=page
        data=get("https://identitytoolkit.googleapis.com/v1/projects/edupulse-mw/accounts:batchGet?"+urllib.parse.urlencode(params))
        ids.update(u["localId"] for u in data.get("users",[]))
        page=data.get("nextPageToken")
        if not page: return ids
accounts=attempt("Auth inventory",count_auth)
owner_ids={k for k,v in founders.items() if v is True} if isinstance(founders,dict) else None
report={"schools":len(schools) if schools is not None else None,"roles":len(roles) if roles is not None else None,"founders":len(owner_ids) if owner_ids is not None else None,"auth_accounts":len(accounts) if accounts is not None else None,"non_founder_auth":len(accounts-owner_ids) if accounts is not None and owner_ids is not None else None,"rules_match":match}
print(json.dumps(report))
clean=schools==set() and roles==set() and owner_ids is not None and bool(owner_ids) and accounts==owner_ids
print("Clean production verified:",clean)
if match is not True or not clean: sys.exit(2)
