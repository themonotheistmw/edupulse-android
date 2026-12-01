'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const founder = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
const start = founder.indexOf('    async function issueSchoolLogin(');
const end = founder.indexOf('    async function ensureFounderVault(', start);
assert.ok(start >= 0 && end > start, 'Founder login functions must exist');
const functions = founder.slice(start, end);

function harness(overrides = {}) {
  const actions = [];
  const state = {
    user: { uid: 'founder' },
    issuedPasscodes: {},
    credentialVault: { async save(uid) { actions.push('vault:' + uid); } },
  };
  const auth = { currentUser: { uid: 'founder' } };
  let isFounder = true;
  const context = {
    state, auth, db: {},
    firebaseConfig: { apiKey: 'emulator-placeholder' },
    ref: (_db, key) => key,
    get: async key => {
      actions.push('read:' + key);
      if (key === 'founders/founder') return { val: () => isFounder };
      if (key === 'schools_platform_v1/schools/ABMT-01') return {
        exists: () => true, val: () => ({ status:'Active' })
      };
      throw Error('Unexpected read ' + key);
    },
    set: async (key, record) => {
      actions.push('write:' + key);
      assert.equal(record.schoolId, 'ABMT-01');
    },
    fetch: async (url, options) => {
      const operation = url.includes('accounts:signUp') ? 'signup' : 'delete';
      actions.push(operation);
      if (overrides.duplicate && operation === 'signup') {
        return { ok:false, json:async () => ({ error: { message:'EMAIL_EXISTS' } }) };
      }
      return { ok:true, json:async () => ({ localId:'staff-123', idToken:'test-token' }) };
    },
  };
  const api = vm.runInNewContext(functions + '\n({ issueSchoolLogin, storeIssuedLoginPasscode })', context);
  return { api, actions, state, auth, setFounder(value) { isFounder = value; }, context };
}

test('Founder-created staff login writes its role after Authentication succeeds', async () => {
  const h = harness();
  const uid = await h.api.issueSchoolLogin('teacher.abmt01.mehraj@edupulse.app', '654321', {
    role:'teacher', schoolId:'ABMT-01', displayName:'Mehraj',
  });
  assert.equal(uid, 'staff-123');
  assert.deepEqual(h.actions, ['read:founders/founder', 'read:schools_platform_v1/schools/ABMT-01', 'signup', 'write:user_roles/staff-123']);
});

test('unverified Founder cannot create an Authentication account', async () => {
  const h = harness();
  h.setFounder(false);
  await assert.rejects(h.api.issueSchoolLogin('teacher.abmt01.mehraj@edupulse.app', '654321', {
    role:'teacher', schoolId:'ABMT-01',
  }), /Founder verification failed/);
  assert.deepEqual(h.actions, ['read:founders/founder']);
});

test('existing Authentication account is not silently assigned a new role', async () => {
  const h = harness({ duplicate:true });
  await assert.rejects(h.api.issueSchoolLogin('teacher.abmt01.mehraj@edupulse.app', '654321', {
    role:'teacher', schoolId:'ABMT-01',
  }), error => error.code === 'auth/email-already-in-use');
  assert.deepEqual(h.actions, ['read:founders/founder', 'read:schools_platform_v1/schools/ABMT-01', 'signup']);
});

test('PIN vault failure does not turn a created login into a failed creation', async () => {
  const h = harness();
  h.state.credentialVault.save = async () => { throw Error('Vault unavailable'); };
  const result = await h.api.storeIssuedLoginPasscode('staff-123', '654321', 'founder');
  assert.equal(result.saved, false);
  assert.equal(result.reason, 'vault_failed');
  assert.equal(h.state.issuedPasscodes['staff-123'].passcode, '654321');
  assert.match(founder, /Login CREATED, but the PIN vault could not save it/);
  assert.match(founder, /do not create this login again/);
});

test('changed Founder session cannot store newly issued credentials', async () => {
  const h = harness();
  h.auth.currentUser.uid = 'different-account';
  const result = await h.api.storeIssuedLoginPasscode('staff-123', '654321', 'founder');
  assert.equal(result.reason, 'session_changed');
  assert.equal(h.state.issuedPasscodes['staff-123'], undefined);
  assert.deepEqual(h.actions, []);
});

test('successful PIN storage reports success', async () => {
  const h = harness();
  const result = await h.api.storeIssuedLoginPasscode('staff-123', '654321', 'founder');
  assert.equal(result.saved, true);
  assert.deepEqual(h.actions, ['vault:staff-123']);
});
