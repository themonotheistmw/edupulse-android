const fs = require('node:fs');
const assert = require('node:assert/strict');
const {initializeTestEnvironment, assertSucceeds, assertFails} = require('@firebase/rules-unit-testing');

(async () => {
  const env = await initializeTestEnvironment({
    projectId:'demo-edupulse',
    database:{host:'127.0.0.1', port:9000, rules:fs.readFileSync('database.rules.json','utf8')}
  });
  try {
    const teacher = {schoolId:'A', role:'teacher', loginEmail:'teacher.a.example@edupulse.app'};
    await env.withSecurityRulesDisabled(c => c.database().ref().set({
      schools_platform_v1:{schools:{A:{status:'Active'}, B:{status:'Active'}}},
      founders:{owner:true},
      user_roles:{
        admin:{schoolId:'A',role:'admin'}, staff:teacher,
        foreign:{...teacher,schoolId:'B'}, family:{...teacher,role:'parent'},
        owner:teacher, legacy:{schoolId:'A',role:'teacher'}
      }
    }));
    const admin = env.authenticatedContext('admin').database();
    const staff = env.authenticatedContext('staff').database();
    const role = uid => admin.ref('user_roles/' + uid + '/role');
    await assertSucceeds(role('staff').set('accountant'));
    assert.deepEqual((await staff.ref('user_roles/staff').once('value')).val(), {...teacher,role:'accountant'});
    await assertSucceeds(role('staff').set('teacher'));
    for (const uid of ['admin','foreign','family','owner','legacy','missing']) {
      await assertFails(role(uid).set('accountant'));
    }
    await assertFails(role('staff').set('admin'));
    await assertFails(role('staff').remove());
    await assertFails(admin.ref('user_roles/staff/loginEmail').set('new@example.test'));
    await assertFails(staff.ref('user_roles/staff/role').set('accountant'));
    await env.withSecurityRulesDisabled(c => c.database().ref('schools_platform_v1/schools/A/status').set('Paused'));
    await assertFails(role('staff').set('accountant'));
    console.log('School-scoped teacher and accountant role changes passed.');
  } finally { await env.cleanup(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
