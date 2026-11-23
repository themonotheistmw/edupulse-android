// All DB and Auth traffic goes to loopback, including fixture provisioning.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright-core');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

const project = 'demo-edupulse-qa';
const teacherName = 'Mr. Example';
const pageOrigin = 'https://school.test';
const root = '/schools_platform_v1';
const school = {code:'TEST', name:'Test School', status:'Active', pins:{admin:'1842',teacher:'2642',parent:'3592'},
  timetable:[{id:'lesson',className:'3rd',subject:'Math',teacher:teacherName}],
  students:[{id:'one',admNo:'101',name:'Learner One',className:'3rd',parentPin:'3592',guardian:'Example Guardian',monthlyFee:500,feeStatus:'Pending'},
            {id:'two',admNo:'102',name:'Learner Two',className:'3rd',parentPin:'3592',monthlyFee:500,feeStatus:'Pending'}]};
function databaseURL(path, query) {
  const url = new URL('http://127.0.0.1:9000');
  url.pathname = path; url.search = query || ''; url.searchParams.set('ns',project+'-default-rtdb');
  return url;
}
async function main() {
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
  assert.equal(process.env.FIREBASE_DATABASE_EMULATOR_HOST,'127.0.0.1:9000');
  const auth = getAuth(initializeApp({projectId:project}));
  const email = 'founder@example.invalid', password = 'test-only-4125';
  const user = await auth.createUser({email,password});
  await auth.setCustomUserClaims(user.uid,{founder:true});
  const seed = await fetch(databaseURL(root+'.json'),{method:'PUT',headers:{Authorization:'Bearer owner'},body:JSON.stringify({schools:{TEST:school}})});
  assert.equal(seed.status,200);
  const html = fs.readFileSync('app/src/main/assets/index.html','utf8').replace("claims.aud !== 'edupulse-mw'", "claims.aud !== '"+project+"'");
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',args:['--no-sandbox']});
  const errors=[];
  try {
    async function device(owner=false) {
      const context = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
      if (owner) await context.addInitScript(()=>{window.AndroidBridge={ownerApiKey:()=> 'emulator-fixture-key'}});
      await context.route('**/*',async route=>{
        const req=route.request(), u=new URL(req.url());
        if (u.origin===pageOrigin) {
          if(u.pathname==='/index.html')return route.fulfill({contentType:'text/html',body:html});
          if(['/icons.js','/ui.css','/chart.js'].includes(u.pathname))return route.fulfill({path:'app/build/generated/uiAssets'+u.pathname});
          return route.abort();
        }
        let target;
        if(u.hostname==='identitytoolkit.googleapis.com' && u.pathname==='/v1/accounts:signInWithPassword')
          target='http://127.0.0.1:9099/identitytoolkit.googleapis.com'+u.pathname+u.search;
        else if(u.hostname==='edupulse-mw-default-rtdb.asia-southeast1.firebasedatabase.app' && u.pathname.startsWith(root))
          target=databaseURL(u.pathname,u.search);
        else return route.abort();
        const res=await fetch(target,{method:req.method(),headers:{'Content-Type':'application/json'},body:req.postData() || undefined,redirect:'error'});
        return route.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
      });
      const page=await context.newPage();
      page.on('pageerror',e=>errors.push(String(e)));
      await page.goto(pageOrigin+'/index.html');
      return page;
    }
    async function login(page,role,pin,identifier) {
      await page.locator('.login-role-btn[data-role="'+role+'"]').click();
      await page.locator('#loginSchoolCodeInput').fill('TEST');
      if(role==='teacher')await page.locator('#loginTeacherNameInput').fill(identifier);
      if(role==='parent')await page.locator('#loginAdmNoInput').fill(identifier);
      await page.locator('#loginPinInput').fill(pin);
      await page.locator('#formLogin button[type=submit]').click();
    }
    const owner=await device(true);
    await owner.locator('#ownerEmail').fill(email);await owner.locator('#loginPinInput').fill(password);
    await owner.locator('#formLogin button[type=submit]').click();
    await owner.locator('.sa-subtab[data-subtab=pins]').click();
    await owner.locator('.btn-sa-change-pin[data-type=teacher]').click();
    await owner.locator('#changePinNewValue').fill('0854');
    const saved=owner.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname===root+'.json');
    await owner.locator('#formChangePin button[type=submit]').click();
    assert.equal((await saved).status(),200);
    const teacher=await device();await login(teacher,'teacher','2642',teacherName);
    await teacher.locator('#loginErrorMsg').waitFor({state:'visible'});
    await login(teacher,'teacher','0854',teacherName);await teacher.locator('#portalTeacher').waitFor({state:'visible'});
    const admin=await device();await login(admin,'admin','1842');await admin.locator('.admin-subtab[data-subtab=fees]').click();
    await admin.locator('.btn-reminder').first().click();await admin.locator('#reminderKind').selectOption('Other charge');
    await admin.locator('#chargeName').fill('Transport');await admin.locator('#reminderAmount').fill('100');
    const written=admin.waitForResponse(r=>r.request().method()==='PUT' && r.url().includes('/feeNotices/'));
    await admin.locator('#postReminder').click();assert.equal((await written).status(),200);
    for(const [id,expected] of [['101',true],['102',false]]) {
      const parent=await device();await login(parent,'parent','3592',id);
      await parent.locator('#noticeToggle').click();
      await parent.locator('#noticeList').getByText(expected ? /Transport for Learner One.*₹100/ : 'No notifications for this account.').waitFor();
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: authenticated founder save to RTDB, changed teacher PIN across sessions (old PIN rejected), fee reminder persisted and displayed in the intended parent UI only.');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
