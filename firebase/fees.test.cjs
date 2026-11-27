const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertFails } = require('@firebase/rules-unit-testing');

async function run() {
  const source = fs.readFileSync('../app/src/main/assets/fee-posting.js', 'utf8');
  assert.equal(source, fs.readFileSync('../founder/web/fee-posting.js', 'utf8'));
  const ctx = vm.createContext({ firebase: { database: { ServerValue: { TIMESTAMP: {'.sv':'timestamp'} } } } });
  vm.runInContext(source, ctx);
  const env = await initializeTestEnvironment({ projectId: 'demo-edupulse', database: {host:'127.0.0.1',port:9000, rules: fs.readFileSync('database.rules.json','utf8')} });
  const path = 'schools_platform_v1/schools/A';
  try {
    await env.withSecurityRulesDisabled(async c => c.database().ref().set({
      founders:{owner:true},user_roles:{a:{schoolId:'A',role:'accountant'},b:{schoolId:'B',role:'accountant'},p:{schoolId:'A',role:'parent',studentId:'s'}},
      schools_platform_v1:{schools:{A:{status:'Active',students:{s:{name:'Example',feeBalance:100,totalPaid:0},t:{name:'Second'}}}}},
      founder_passcode_vault:{fixture:true}
    }));
    const acct=env.authenticatedContext('a').database(), owner=env.authenticatedContext('owner').database();
    const post=(db,actor,details)=>ctx.postSchoolFee(db,'A','s',details,actor,'2026-11-27');
    const req=(id,rupees)=>({id,type:'PAYMENT',amountPaise:rupees*100});
    for (const db of [acct,owner,env.unauthenticatedContext().database()]) {
      await assertFails(db.ref('founder_passcode_vault').once('value'));
      await assertFails(db.ref('founder_passcode_vault/new').set('fixture'));
    }
    await assertFails(env.authenticatedContext('b').database().ref(path+'/students').once('value'));
    await assertFails(env.authenticatedContext('p').database().ref(path+'/students/t').once('value'));
    await assertFails(acct.ref(path+'/students/s/name').set('Changed'));
    await assertFails(acct.ref(path+'/students/s/feeBalance').set(12));
    await assertFails(acct.ref(path+'/payments/s/partial').set({type:'PAYMENT',amountPaise:100,receiptNo:'x',recordedBy:'a',recordedAt:1}));
    const first=req('one',30), second=req('two',20);
    await Promise.all([post(acct,'a',first),post(owner,'owner',second)]);
    await post(acct,'a',first);
    const student=()=>owner.ref(path+'/students/s').get().then(s=>s.val());
    assert.equal((await student()).feeBalance,50); assert.equal((await student()).totalPaid,50);
    const third=req('three',75);await post(acct,'a',third);
    const reverse={id:'rev_three',originalId:'three',type:'REVERSAL',amountPaise:7500,receiptNo:'REV-'+third.receiptNo};
    await post(acct,'a',reverse);await post(acct,'a',reverse);
    assert.equal((await student()).feeBalance,50);assert.equal((await student()).totalPaid,50);
    await post(acct,'a',{id:'waiver',type:'WAIVER',amountPaise:1000});
    assert.equal((await student()).feeBalance,40);assert.equal((await student()).totalPaid,50);
    assert.equal(Object.keys((await owner.ref(path+'/payments/s').get()).val()).length,5);
    await owner.ref(path+'/status').set('Paused');
    await assertFails(acct.ref(path+'/receiptCounter').set(200));
    console.log('Passed vault isolation, school scoping, atomic payments, concurrent posts, retry, waiver and reversal checks.');
  } finally { await env.cleanup(); }
}
run().then(()=>process.exit(0), e=>{console.error(e);process.exit(1);});
