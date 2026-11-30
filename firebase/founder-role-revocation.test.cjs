'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
const start = html.indexOf("      root.querySelectorAll('[data-revoke-uid]')");
const end = html.indexOf('\n    }\n\n    function renderBackups', start);
assert.ok(start >= 0 && end > start, 'Founder revoke handler must be present');
const body = html.slice(start, end);

function harness({ role = 'teacher', currentRole, auditFails = false } = {}) {
  const original = { schoolId:'ABMT-01', role, loginEmail:'teacher.abmt01.member@edupulse.app' };
  let onClick, pending;
  const updates = [], audits = [], messages = [], sync = [];
  const button = {
    dataset:{revokeUid:'member-uid'},
    addEventListener:(_name, callback) => { onClick = callback; }
  };
  const context = {
    root:{querySelectorAll:() => [button]},
    state:{user:{uid:'founder-uid'},userRoles:{'member-uid':original},issuedPasscodes:{'member-uid':{passcode:'123456'}}},
    confirmAction:(_heading, _message, callback) => { pending = callback(); },
    showToast:(message,type) => messages.push({message,type}),
    showSyncError:(message) => sync.push(message),
    setSyncState:() => {},
    db:{},ref:(_db,p) => p,
    runTransaction:async (_ref, update) => {
      const next = update(currentRole === undefined ? {...original} : {...currentRole});
      updates.push(next);
      return {committed:next !== undefined};
    },
    writeAudit:async (...args) => {
      if (auditFails) throw Error('audit unavailable');
      audits.push(args);
    }
  };
  vm.runInNewContext(body, context);
  return {click:async () => {onClick();await pending;}, updates,audits,messages,sync,context};
}

test('Founder revocation conditionally removes the same school role and records an audit', async () => {
  const h = harness();
  await h.click();
  assert.deepEqual(h.updates, [null]);
  assert.equal(h.audits.length, 1);
  assert.equal(h.audits[0][1], 'REVOKE_LOGIN');
  assert.equal(h.context.state.issuedPasscodes['member-uid'], undefined);
  assert.match(h.messages.at(-1).message, /Access revoked/);
});

test('Concurrent school or role reassignment cannot be revoked from a stale list', async () => {
  const h = harness({currentRole:{schoolId:'OTHER-03',role:'admin',loginEmail:'admin.other03.member@edupulse.app'}});
  await h.click();
  assert.equal(h.updates[0],undefined);
  assert.equal(h.audits.length,0);
  assert.match(h.sync[0], /assignment changed/);
  assert.ok(h.context.state.issuedPasscodes['member-uid']);
});

test('Revoking Founder access is refused in the client', async () => {
  const h = harness({role:'founder'});
  await h.click();
  assert.equal(h.updates.length,0);
  assert.match(h.messages[0].message,/cannot be revoked/);
});

test('A post-revocation audit error does not falsely claim that access remained active', async () => {
  const h = harness({auditFails:true});
  await h.click();
  assert.deepEqual(h.updates,[null]);
  assert.match(h.messages.at(-1).message,/Access revoked, but the audit record/);
});

test('Copied credentials correctly label administrator, accountant, teacher and parent', () => {
  assert.match(html, /accountant:'Accountant',parent:'Parent'/);
});
