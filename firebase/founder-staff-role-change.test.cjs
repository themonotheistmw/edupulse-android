'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
const start = html.indexOf("      root.querySelectorAll('[data-edit-staff-role]')");
const end = html.indexOf("      root.querySelectorAll('[data-delete-admin]')", start);
assert.ok(start >= 0 && end > start);
const code = html.slice(start, end);

function harness(selectedRole, {legacyEmailMissing = false} = {}) {
  const role = { schoolId:'ABMT-01', role:'teacher', displayName:'Old Name',
    loginEmail:'teacher.abmt01.oldname@edupulse.app' };
  if (legacyEmailMissing) delete role.loginEmail;
  const clicks = [], messages = [], records = [], audits = [];
  const button = { dataset:{editStaffRole:'staff-uid'} };
  const context = {
    root:{querySelectorAll:()=>[button]}, state:{user:{uid:'founder-uid'}, userRoles:{'staff-uid':role}},
    window:{prompt:(_label, defaultValue)=>{clicks.push(defaultValue);return clicks.length===1?'New Name':selectedRole;}},
    showToast:(message,type)=>messages.push({message,type}),
    showSyncError:error=>{throw Error(error);},
    buildAuthEmail:()=>role.loginEmail,
    ref:(_db,key)=>key, db:{},
    runTransaction:async (_ref,update)=>{records.push(update({...role}));return {committed:true};},
    writeAudit:async (...args)=>audits.push(args)
  };
  vm.runInNewContext(code, context);
  return {run:()=>button.onclick(),records,audits,messages};
}

test('Changing role without migrating the immutable Authentication email is refused', async () => {
  const h = harness('admin');
  await h.run();
  assert.equal(h.records.length,0);
  assert.equal(h.audits.length,0);
  assert.match(h.messages[0].message,/Role changes require a verified Authentication email migration/);
});

test('Editing a staff display name preserves the matching role and login email', async () => {
  const h = harness('teacher');
  await h.run();
  assert.equal(h.records.length,1);
  assert.equal(h.records[0].role,'teacher');
  assert.equal(h.records[0].displayName,'New Name');
  assert.equal(h.records[0].loginEmail,'teacher.abmt01.oldname@edupulse.app');
  assert.equal(h.audits.length,1);
});

test('Renaming a legacy staff account does not invent an unverified Auth login email', async () => {
  const h = harness('teacher', {legacyEmailMissing:true});
  await h.run();
  assert.equal(h.records.length,1);
  assert.equal(Object.hasOwn(h.records[0], 'loginEmail'),false);
  assert.equal(h.records[0].displayName,'New Name');
});
