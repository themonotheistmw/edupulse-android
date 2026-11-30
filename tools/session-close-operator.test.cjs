'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { apply } = require('./apply-session-close.cjs');
const { sessionFingerprintInput } = require('../founder/web/session-close.js');

function harness(options = {}) {
  let school = {
    academicSession: '2026-27',
    students: { pupil: { name: 'Pupil', className: '3rd', status: 'Active', feeBalance: 250 } },
    marks: { pupil: { F1: { Math: 17 } } },
  };
  const plan = {
    actor: 'founder', ending: '2026-27', next: '2027-28', last: '5th',
    classes: ['3rd', '4th', '5th'], choices: { pupil: 'Promote' },
    hash: createHash('sha256').update(sessionFingerprintInput(school)).digest('hex'),
  };
  let transactions = 0, connections = 0, closes = 0;
  const snapshot = value => ({ val: () => value });
  const schoolRef = {
    on() {}, off() {},
    once: async () => snapshot(school),
    transaction: async fn => {
      transactions++;
      const reviewed = fn(school);
      if (reviewed === undefined) return { committed: false };
      school = reviewed;
      return { committed: true };
    },
  };
  const database = { ref: resource => {
    if (resource === 'schools_platform_v1/schools/ABMT-01') return schoolRef;
    if (resource === 'sessionCloseRequests/ABMT-01') return { once: async () => snapshot(plan) };
    if (resource === 'founders/founder') return { once: async () => snapshot(options.revokeFounder ? false : true) };
    throw Error(`Unexpected read: ${resource}`);
  } };
  const deps = {
    app: { initializeApp: () => { connections++; return {}; }, deleteApp: async () => { closes++; } },
    database: { getDatabase: () => database },
  };
  return { deps, plan, status: () => ({ transactions, connections, closes, school }) };
}

test('Year-end operator defaults to a read-only dry run', async () => {
  const h = harness();
  const result = await apply('ABMT-01', 'https://example.invalid', { deps: h.deps });
  assert.equal(result.applied, false);
  assert.equal(h.status().transactions, 0);
  assert.equal(h.status().school.students.pupil.className, '3rd');
  assert.equal(h.status().closes, 1);
});

test('Explicit apply commits a reviewed year-end archive once', async () => {
  const h = harness();
  const result = await apply('ABMT-01', 'https://example.invalid', { execute: true, deps: h.deps });
  assert.equal(result.applied, true);
  assert.equal(h.status().transactions, 1);
  assert.equal(h.status().school.students.pupil.className, '4th');
  assert.equal(h.status().school.students.pupil.feeBalance, 250);
  assert.equal(h.status().school.archives['2026-27'].students.pupil.className, '3rd');
  assert.equal(h.status().closes, 1);
});

test('Revoked Founder cannot even preview a stale year-end plan', async () => {
  const h = harness({ revokeFounder: true });
  await assert.rejects(apply('ABMT-01', 'https://example.invalid', { deps: h.deps }), /current Founder/);
  assert.equal(h.status().transactions, 0);
  assert.equal(h.status().closes, 1);
});

test('Invalid school code and missing database URL fail before connecting', async () => {
  const h = harness();
  await assert.rejects(apply('../other', 'https://example.invalid', { deps: h.deps }), /school code/);
  await assert.rejects(apply('ABMT-01', '', { deps: h.deps }), /FIREBASE_DATABASE_URL/);
  assert.equal(h.status().connections, 0);
});
