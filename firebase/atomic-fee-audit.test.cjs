'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const schoolSource = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/fee-posting.js'), 'utf8');
const founderSource = fs.readFileSync(path.join(__dirname, '../founder/web/fee-posting.js'), 'utf8');
assert.equal(schoolSource, founderSource, 'Both apps must use the same fee posting logic');
const context = vm.createContext({ firebase: { database: { ServerValue: { TIMESTAMP: 12345 } } } });
vm.runInContext(schoolSource, context);

function fakeSchool({ rejectAudit = false } = {}) {
  const root = { schools_platform_v1: { schools: { TEST: {
    students: { pupil: { feeBalance: 100, totalPaid: 0 } }, payments: {}, auditLogs: {}
  } } } };
  const deepCopy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const at = p => p.split('/').filter(Boolean).reduce((v, k) => v?.[k], root);
  const put = (object, p, v) => {
    const keys = p.split('/').filter(Boolean);
    let current = object;
    for (const key of keys.slice(0, -1)) current = current[key] ||= {};
    current[keys.at(-1)] = v;
  };
  function makeRef(p) {
    return {
      child: segment => makeRef(p + '/' + segment),
      get: async () => ({ val: () => deepCopy(at(p)) }),
      update: async patch => {
        if (rejectAudit && Object.keys(patch).some(key => key.startsWith('auditLogs/'))) {
          throw Error('Simulated security-rule denial on audit write');
        }
        const next = deepCopy(root);
        for (const [key, value] of Object.entries(patch)) put(next, p + '/' + key, value);
        Object.assign(root, next);
      }
    };
  }
  return { db: { ref: makeRef }, snapshot: () => deepCopy(root.schools_platform_v1.schools.TEST) };
}

test('receipt, balances and audit event are part of the same update', async () => {
  const fixture = fakeSchool();
  const request = { id: 'receipt1', type: 'PAYMENT', amountPaise: 1500, receiptNo: 'TEST-1' };
  await context.postSchoolFee(fixture.db, 'TEST', 'pupil', request, 'accountant1', '2026-12-01', 'accountant');
  const school = fixture.snapshot();
  assert.equal(school.students.pupil.feeBalance, 85);
  assert.equal(school.payments.pupil.receipt1.recordedBy, 'accountant1');
  assert.equal(school.auditLogs.fee_receipt1.actorUid, 'accountant1');
  assert.equal(school.auditLogs.fee_receipt1.role, 'accountant');
  assert.equal(school.auditLogs.fee_receipt1.action, 'RECORD_PAYMENT');
  assert.equal(school.auditLogs.fee_receipt1.details.receiptNo, 'TEST-1');
  await context.postSchoolFee(fixture.db, 'TEST', 'pupil', request, 'accountant1', '2026-12-01', 'accountant');
  assert.equal(Object.keys(fixture.snapshot().auditLogs).length, 1, 'idempotent retry must not duplicate audit');
});

test('rejected audit write leaves both receipt and balance untouched', async () => {
  const fixture = fakeSchool({ rejectAudit: true });
  const request = { id: 'receipt2', type: 'WAIVER', amountPaise: 2000, receiptNo: 'WVR-2' };
  await assert.rejects(
    context.postSchoolFee(fixture.db, 'TEST', 'pupil', request, 'accountant1', '2026-12-01', 'accountant'),
    /security-rule denial/
  );
  const school = fixture.snapshot();
  assert.equal(school.students.pupil.feeBalance, 100);
  assert.deepEqual(school.payments, {});
  assert.deepEqual(school.auditLogs, {});
});

test('Founder reversal uses an authorized Founder audit action', async () => {
  const fixture = fakeSchool();
  const request = { id: 'credit1', type: 'WAIVER', amountPaise: 1000, receiptNo: 'WVR-1' };
  await context.postSchoolFee(fixture.db, 'TEST', 'pupil', request, 'founder1', '2026-12-01', 'founder');
  assert.equal(fixture.snapshot().auditLogs.fee_credit1.role, 'founder');
  assert.equal(fixture.snapshot().auditLogs.fee_credit1.action, 'RECORD_WAIVER');
});
