'use strict';

// Offline rule regression checks. Validate with Firebase Emulator before deployment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'database.rules.json'), 'utf8')).rules;
const schoolRules = rules.schools_platform_v1.schools.$schoolId;
const database = {
  founders: { founder: true },
  user_roles: {
    principal: { schoolId: 'ABMT-01', role: 'admin' },
    accountant: { schoolId: 'ABMT-01', role: 'accountant' },
    teacher: { schoolId: 'ABMT-01', role: 'teacher' },
    otherAccountant: { schoolId: 'OTHER', role: 'accountant' }
  },
  schools_platform_v1: { schools: { 'ABMT-01': { status: 'Active' } } }
};

class Snap {
  constructor(value) { this.value = value; }
  child(p) {
    return new Snap(String(p).split('/').reduce((value, k) => value && typeof value === 'object' ? value[k] : undefined, this.value));
  }
  val() { return this.value === undefined ? null : this.value; }
  exists() { return this.value !== undefined && this.value !== null; }
  isNumber() { return typeof this.value === 'number'; }
  isString() { return typeof this.value === 'string'; }
  hasChildren(keys) { return keys.every(k => this.child(k).exists()); }
}

const expense = { id: 'exp_1', category: 'Maintenance', amount: 100, title: 'Repair', date: '2026-11-30', createdAt: 42, recordedByUid: 'accountant' };
const entry = { id: 'lg_1', kind: 'DEBIT', mode: 'Cash', amount: 100, category: 'Supplies', date: '2026-11-30', title: 'Paper', recordedBy: 'Accountant', createdAt: 42, recordedByUid: 'accountant' };

function evalRule(expression, { uid = 'accountant', before = null, after = expense, expenseId = 'exp_1', entryId = 'lg_1' } = {}) {
  return Boolean(vm.runInNewContext(expression, {
    auth: uid ? { uid } : null, root: new Snap(database), data: new Snap(before), newData: new Snap(after),
    $schoolId: 'ABMT-01', $expenseId: expenseId, $entryId: entryId
  }));
}

for (const [collection, idKey, validRecord] of [
  ['expenses', '$expenseId', expense], ['ledgerEntries', '$entryId', entry]
]) {
  test(`${collection}: collection-wide edits are limited to Principal and Founder`, () => {
    const expr = schoolRules[collection]['.write'];
    assert.equal(evalRule(expr, { uid: 'principal' }), true);
    assert.equal(evalRule(expr, { uid: 'accountant' }), false);
    assert.equal(evalRule(expr, { uid: 'teacher' }), false);
    assert.equal(evalRule(expr, { uid: 'otherAccountant' }), false);
    // Founder permission is inherited from the parent /schools rule.
    assert.equal(evalRule(rules.schools_platform_v1.schools['.write'], { uid: 'founder' }), true);
  });

  test(`${collection}: accountant may append a valid entry but cannot modify or delete it`, () => {
    const expr = schoolRules[collection][idKey]['.write'];
    assert.equal(evalRule(expr, { after: validRecord }), true);
    assert.equal(evalRule(expr, { before: validRecord, after: { ...validRecord, amount: 1 } }), false);
    assert.equal(evalRule(expr, { before: validRecord, after: null }), false);
    assert.equal(evalRule(expr, { after: null }), false);
    assert.equal(evalRule(expr, { uid: 'otherAccountant', after: validRecord }), false);
    assert.equal(evalRule(expr, { uid: 'teacher', after: validRecord }), false);
    database.schools_platform_v1.schools['ABMT-01'].status = 'Paused';
    assert.equal(evalRule(expr, { after: validRecord }), false);
    database.schools_platform_v1.schools['ABMT-01'].status = 'Active';
  });

  test(`${collection}: rejects forged author, mismatched record ID, and invalid amount`, () => {
    const expr = schoolRules[collection][idKey]['.write'];
    assert.equal(evalRule(expr, { after: { ...validRecord, recordedByUid: 'principal' } }), false);
    assert.equal(evalRule(expr, { after: { ...validRecord, id: 'another' } }), false);
    assert.equal(evalRule(expr, { after: { ...validRecord, amount: -5 } }), false);
    assert.equal(evalRule(expr, { after: { ...validRecord, amount: '100' } }), false);
    assert.equal(evalRule(expr, { after: { ...validRecord, title: '' } }), false);
    assert.equal(evalRule(expr, { after: { ...validRecord, recordedByUid: undefined } }), false);
  });
}

test('voucher posting adds authenticated UID without rewriting prior entries', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/index.html'), 'utf8');
  assert.match(html, /createdAt: Date\.now\(\), recordedByUid: state\.user\.uid/);
  assert.match(html, /recordedBy: state\.displayName \|\| state\.user\.uid, createdAt: Date\.now\(\), recordedByUid: state\.user\.uid/);
  assert.match(html, /await set\(ref\(db, `schools_platform_v1\/schools\/\$\{state\.schoolId\}\/expenses\/\$\{id\}`\)/);
  assert.match(html, /await set\(ref\(db, `schools_platform_v1\/schools\/\$\{state\.schoolId\}\/ledgerEntries\/\$\{id\}`\)/);
});
