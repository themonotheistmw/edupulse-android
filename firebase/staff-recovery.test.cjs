'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const source = fs.readFileSync('founder/web/index.html', 'utf8');
const start = source.indexOf('async function recoverExistingStaffLogin(');
const end = source.indexOf('async function ensureFounderVault()', start);
assert(start > 0 && end > start, 'Founder recovery function must exist');
const fnSource = source.slice(start, end);
const rolePath = 'user_roles/staff-uid';
const values = new Map([
  ['founders/founder-uid', true],
  ['founders/staff-uid', null],
  ['schools_platform_v1/schools/ABMT-01', {name: 'ABMT'}]
]);
let writes = [], audit = [];
const account = {localId: 'staff-uid', idToken: 'test-token', email: 'accountant.abmt01.refazahmadganaie@edupulse.app'};
const context = {
  state: {user: {uid: 'founder-uid'}},
  auth: {currentUser: {uid: 'founder-uid'}},
  db: {},
  firebaseConfig: {apiKey: 'test-key'},
  ref: (_, path) => path,
  get: async path => ({val: () => values.get(path), exists: () => values.has(path) && values.get(path) != null}),
  set: async (path, value) => {writes.push(path); values.set(path, value);},
  serverTimestamp: () => 12345,
  writeAudit: async (...args) => audit.push(args),
  fetch: async (_, options) => {
    const request = JSON.parse(options.body);
    assert.equal(request.email, account.email);
    assert.equal(request.password, '123456');
    return {ok: true, json: async () => account};
  }
};
vm.createContext(context);
vm.runInContext(fnSource, context);
(async () => {
  const payload = {role: 'accountant', schoolId: 'ABMT-01', loginEmail: account.email, displayName: 'Refaz Ahmad Ganaie'};
  await context.recoverExistingStaffLogin(account.email, '123456', payload);
  assert.deepEqual(writes, [rolePath]);
  assert.equal(values.get(rolePath).role, 'accountant');
  assert.equal(audit.length, 1);
  await assert.rejects(context.recoverExistingStaffLogin(account.email, '123456', payload), /already has a role/);
  assert.equal(writes.length, 1, 'Existing roles must never be overwritten');
  values.delete(rolePath);
  await assert.rejects(context.recoverExistingStaffLogin(account.email, '123456', {...payload, role: 'parent'}), /Only staff accounts/);
  assert.equal(writes.length, 1);
  console.log('Founder staff recovery guards and existing-role preservation passed');
})().catch(error => {console.error(error); process.exitCode = 1;});
