const fs = require('node:fs');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

(async () => {
  const env = await initializeTestEnvironment({projectId:'demo-edupulse',database:{host:'127.0.0.1',port:9000,rules:fs.readFileSync('database.rules.json','utf8')}});
  try {
    await env.withSecurityRulesDisabled(async c => c.database().ref().set({
      founders:{founder:true},user_roles:{old:{role:'admin',schoolId:'ABMT-01'},new:{role:'admin',schoolId:'ABMT-01'}},
      schools_platform_v1:{schools:{'ABMT-01':{status:'Active'}}}
    }));
    const recent = env.authenticatedContext('founder',{auth_time:Math.floor(Date.now()/1000)}).database();
    const stale = env.authenticatedContext('founder',{auth_time:Math.floor(Date.now()/1000)-3600}).database();
    const staff = env.authenticatedContext('old',{auth_time:Math.floor(Date.now()/1000)}).database();
    const path='admin_deletion_requests/request_test';
    const payload={founderUid:'founder',targetUid:'old',targetEmail:'admin.abmt01@edupulse.app',schoolId:'ABMT-01',status:'pending',createdAt:{'.sv':'timestamp'}};
    await assertFails(staff.ref(path).set(payload));
    await assertFails(stale.ref(path).set(payload));
    await assertFails(recent.ref(path).set({...payload,founderUid:'other'}));
    await assertFails(recent.ref(path).set({...payload,targetUid:'founder'}));
    await assertFails(recent.ref(path).set({...payload,schoolId:'WRONG'}));
    await assertSucceeds(recent.ref(path).set(payload));
    await assertFails(recent.ref(path).update({status:'completed'}));
    await assertFails(recent.ref(path).remove());
    await assertFails(recent.ref('admin_deletion_audit/log1').set({status:'completed'}));
    assert.equal((await recent.ref(path).get()).val().targetUid,'old');
    console.log('Founder deletion request authorization, fresh-auth, immutability and audit deny-write tests passed.');
  } finally { await env.cleanup(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
