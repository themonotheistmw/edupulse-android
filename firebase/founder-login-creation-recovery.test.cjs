'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
const start = html.indexOf('    async function issueSchoolLogin(email, password, roleRecord) {');
const end = html.indexOf('\n    async function storeIssuedLoginPasscode', start);
assert.ok(start > -1 && end > start);
const source = html.slice(start, end);

function harness({ errorCode = null, savedRole = null, roleReadFails = false, schoolStatus = 'Active', schoolMissing = false,
  parent = false, student = { admNo: '366', status: 'Active' }, signUpNetworkFails = false, signUpInvalidJson = false,
  signUpPartialResponse = false } = {}) {
  const role = parent ? { role:'parent', schoolId:'ABMT-01', studentId:'student-key', admNo:'366',
    loginEmail:'parent.abmt01.366@edupulse.app', assignedAt:{'.sv':'timestamp'} } :
    { role: 'teacher', schoolId: 'ABMT-01', loginEmail: 'teacher.abmt01.mehraj@edupulse.app', displayName: 'Mehraj', assignedAt: { '.sv': 'timestamp' } };
  const requests = [], writes = [];
  const context = {
    state: { user: { uid: 'founder' } }, auth: { currentUser: { uid: 'founder' } }, db: {},
    firebaseConfig: { apiKey: 'test-api-key' },
    ref: (_, resource) => resource,
    get: async resource => {
      if (resource === 'founders/founder') return { val: () => true };
      if (resource === 'schools_platform_v1/schools/ABMT-01') return {
        exists: () => !schoolMissing, val: () => schoolMissing ? null : { status: schoolStatus }
      };
      if (resource === 'schools_platform_v1/schools/ABMT-01/students/student-key') return {
        exists: () => student !== null, val: () => student
      };
      if (resource === 'user_roles/new-uid') {
        if (roleReadFails) throw Error('Read timed out');
        return { val: () => savedRole };
      }
      throw Error(`Unexpected read ${resource}`);
    },
    set: async (resource, value) => {
      writes.push({ resource, value });
      if (errorCode) throw Object.assign(Error(errorCode), { code: errorCode });
    },
    fetch: async (url, options) => {
      const operation = url.includes('signUp') ? 'signUp' : url.includes('delete') ? 'delete' : 'unknown';
      requests.push({ operation, body: JSON.parse(options.body) });
      if (operation === 'signUp' && signUpNetworkFails) throw Error('Network disconnected after server received signUp');
      return { ok: true, json: async () => {
        if (operation === 'signUp' && signUpInvalidJson) throw Error('Truncated response');
        if (operation === 'signUp' && signUpPartialResponse) return {localId:'new-uid'};
        return operation === 'signUp' ? { localId: 'new-uid', idToken: 'fresh-token' } : {};
      } };
    },
    admissionIndexKey: value => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ''),
  };
  return { issue: () => vm.runInNewContext(`${source}\n issueSchoolLogin(${JSON.stringify(role.loginEmail)}, '123456', role)`, { ...context, role }), role, requests, writes };
}

test('Ordinary account creation still links the new Auth UID to its school role', async () => {
  const h = harness();
  assert.equal(await h.issue(), 'new-uid');
  assert.equal(h.writes.length, 1);
  assert.deepEqual(h.requests.map(r => r.operation), ['signUp']);
});

test('Lost role-write acknowledgment is treated as success when the role was actually saved', async () => {
  const known = harness().role;
  const h = harness({ errorCode: 'network-error', savedRole: { ...known, assignedAt: 1796031000000 } });
  assert.equal(await h.issue(), 'new-uid');
  assert.deepEqual(h.requests.map(r => r.operation), ['signUp']);
});

test('Definitively denied role creation removes only the freshly created Auth account when no role exists', async () => {
  const h = harness({ errorCode: 'PERMISSION_DENIED' });
  await assert.rejects(h.issue(), /newly created login was removed/);
  assert.deepEqual(h.requests.map(r => r.operation), ['signUp', 'delete']);
  assert.equal(h.requests[1].body.idToken, 'fresh-token');
});

test('A different existing role is never silently overwritten or deleted', async () => {
  const h = harness({ errorCode: 'PERMISSION_DENIED', savedRole: { role: 'admin', schoolId: 'ABMT-01' } });
  await assert.rejects(h.issue(), /A different role exists/);
  assert.deepEqual(h.requests.map(r => r.operation), ['signUp']);
});

test('Uncertain role status never triggers destructive account compensation', async () => {
  const h = harness({ errorCode: 'PERMISSION_DENIED', roleReadFails: true });
  await assert.rejects(h.issue(), /Role save status is unknown/);
  assert.deepEqual(h.requests.map(r => r.operation), ['signUp']);
});

test('No Authentication account is issued for a paused school', async () => {
  const h = harness({ schoolStatus: 'Paused' });
  await assert.rejects(h.issue(), /school is missing or paused/);
  assert.equal(h.requests.length, 0);
  assert.equal(h.writes.length, 0);
});

test('No Authentication account is issued for a removed school', async () => {
  const h = harness({ schoolMissing: true });
  await assert.rejects(h.issue(), /school is missing or paused/);
  assert.equal(h.requests.length, 0);
  assert.equal(h.writes.length, 0);
});

test('Parent account preflight rejects a deleted student and a changed admission number', async () => {
  for (const student of [null, { admNo:'367', status:'Active' }, { admNo:'366', status:'Left' }]) {
    const h = harness({ parent:true, student });
    await assert.rejects(h.issue(), /Student record or admission number changed/);
    assert.deepEqual(h.requests, []);
    assert.equal(h.writes.length, 0);
  }
});

test('Parent account creation proceeds when the live student and admission number match', async () => {
  const h = harness({ parent:true });
  assert.equal(await h.issue(), 'new-uid');
  assert.deepEqual(h.requests.map(r => r.operation), ['signUp']);
  assert.equal(h.writes[0].value.studentId, 'student-key');
});

test('Interrupted signUp or an invalid response never invites duplicate account issuance', async () => {
  for (const failure of [{signUpNetworkFails:true},{signUpInvalidJson:true},{signUpPartialResponse:true}]) {
    const h = harness(failure);
    await assert.rejects(h.issue(),/Authentication creation status is unknown.*Inspect the Auth account before retrying/);
    assert.deepEqual(h.requests.map(r=>r.operation),['signUp']);
    assert.equal(h.writes.length,0);
  }
});
