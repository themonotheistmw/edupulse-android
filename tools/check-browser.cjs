const {chromium} = require('playwright-core');
const fs = require('node:fs'), assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',args:['--no-sandbox']});
  try {
    const p = await browser.newPage({viewport:{width:390,height:844}});
    const school = {code:'TEST',name:'Example School',status:'Active',pins:{admin:'demo-admin',parent:'family'},students:[
      {id:'s1',name:'Example One',guardian:'Guardian One',admNo:'101',className:'1st',parentPin:'family',monthlyFee:500,feeBalance:100,phone:'9876543210',feeStatus:'Pending'},
      {id:'s2',name:'Example Two',admNo:'102',className:'2nd',parentPin:'family',monthlyFee:400,feeStatus:'Pending'}]};
    let writes=0;const errors=[];p.on('pageerror',e=>errors.push(String(e)));
    await p.route('**/*',async r=>{
      const u=new URL(r.request().url());
      if(u.hostname==='school.test'){
        const name=u.pathname.slice(1); const path=name==='index.html'?'app/src/main/assets/index.html':'app/build/generated/uiAssets/'+name;
        return fs.existsSync(path)?r.fulfill({path}):r.abort();
      }
      if(!u.hostname.endsWith('firebasedatabase.app'))return r.abort();
      if(u.pathname==='/schools_platform_v1/schools/TEST.json' && r.request().method()==='GET')return r.fulfill({json:school});
      if(u.pathname.includes('/schools/TEST/feeNotices/') && r.request().method()==='PUT'){
        const key=u.pathname.split('/').pop().replace('.json','');school.feeNotices ||= {}; school.feeNotices[key]=r.request().postDataJSON();writes++;return r.fulfill({json:true});
      }
      throw Error('Unexpected database path '+u.pathname);
    });
    await p.goto('https://school.test/index.html');
    assert.equal(await p.locator('.login-role-btn').count(),3);
    async function login(role,pin,adm){
      await p.locator('.login-role-btn[data-role="'+role+'"]').click();
      await p.locator('#loginSchoolCodeInput').fill('TEST');
      if(adm)await p.locator('#loginAdmNoInput').fill(adm);
      await p.locator('#loginPinInput').fill(pin);await p.locator('#formLogin button[type=submit]').click();
      await p.locator('#btnLogout').waitFor();
    }
    await login('admin','demo-admin');
    await p.locator('.admin-subtab[data-subtab=fees]').click();
    await p.locator('.btn-reminder').first().click();
    assert.equal(await p.locator('#reminderAmount').inputValue(),'600.00');
    await p.locator('#reminderKind').selectOption({label:'Other charge'});await p.locator('#chargeName').fill('Transport');
    await p.locator('#reminderAmount').fill('125.50');await p.locator('#postReminder').click();
    await p.locator('#modalReminder').waitFor({state:'hidden'});assert.equal(writes,1);
    await p.locator('#btnLogout').click();await login('parent','family','101');
    await p.locator('#noticeToggle').click();await p.getByText(/Transport for Example One/).first().waitFor();
    await p.locator('#btnLogout').click();await login('parent','family','102');await p.locator('#noticeToggle').click();
    await p.getByText('No notifications for this account.').waitFor();assert.equal(writes,1);assert.deepEqual(errors,[]);
    console.log('Passed admin reminder composition, single targeted write and two distinct parent inboxes at 390px.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
