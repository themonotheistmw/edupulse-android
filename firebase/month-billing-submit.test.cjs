'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const signature = "document.getElementById('formBillMonth').addEventListener('submit', async (e) => {";
const start = html.indexOf(signature);
const end = html.indexOf('\n      });', start + signature.length);
assert.ok(start > -1 && end > start);
const body = html.slice(start + signature.length, end);
const databaseRules = JSON.parse(fs.readFileSync(path.join(__dirname, 'database.rules.json'), 'utf8')).rules;

function harness(options = {}) {
  const state = {
    role: 'admin', user: { uid: 'principal' }, schoolId: 'ABMT-01', connected: true,
    school: { billedMonths: options.alreadyBilled ? { '2026-11': true } : {}, students: options.students || { child: { monthlyFee: 100, feeBalance: 0, status: 'Active' } } },
  };
  const button = { disabled: false }, form = { dataset: {}, querySelector: () => button };
  const updates = [], gets = [], tasks = [], notices = [], statuses = [];
  const context = {
    e: { preventDefault() {}, target: form }, state,
    document: { getElementById: (id) => id === 'billMonthInput' ? { value: '2026-11' } : null },
    toArr: (value) => Object.entries(value || {}).map(([key, data]) => ({ ...data, _key: key })),
    firebase: { database: { ServerValue: { increment: (num) => ({ inc: num }) } } },
    todayIST: () => '2026-11-30',
    db: {}, ref: (_db, resource) => resource,
    get: (resource) => {
      gets.push(resource);
      if (options.conflict && gets.length === 2) return Promise.resolve({ exists: () => true });
      return new Promise((resolve) => tasks.push(resolve));
    },
    update: async (resource, values) => {
      updates.push({ resource, values });
      if (options.conflict) throw Object.assign(Error('Permission denied'), { code: 'PERMISSION_DENIED' });
      if (options.failUpdate) throw Error('Network failed');
    },
    writeAudit: async () => {}, closeModal() {},
    showToast: (message) => notices.push(message),
    setSyncPill: (mode) => statuses.push(mode),
  };
  const submit = () => vm.runInNewContext(`(async () => { ${body}\n })()`, context);
  return { submit, updates, gets, tasks, notices, statuses, form, button };
}

test('Repeated taps while billing is pending trigger only one billing request', async () => {
  const h = harness();
  const first = h.submit();
  await h.submit();
  assert.equal(h.gets.length, 1);
  assert.equal(h.button.disabled, true);
  assert.equal(h.form.dataset.submitting, '1');
  h.tasks[0]({ exists: () => false });
  await first;
  assert.equal(h.updates.length, 1);
  assert.equal(h.button.disabled, false);
  assert.equal(h.statuses.at(-1), 'connected');
});

test('Freshly billed month blocks the update even when local state was stale', async () => {
  const h = harness();
  const first = h.submit();
  h.tasks[0]({ exists: () => true });
  await first;
  assert.equal(h.updates.length, 0);
  assert.match(h.notices[0], /already billed by another session/);
  assert.equal(h.form.dataset.submitting, '');
});

test('Already billed local month does not make an extra network request', async () => {
  const h = harness({ alreadyBilled: true });
  await h.submit();
  assert.equal(h.gets.length, 0);
  assert.equal(h.updates.length, 0);
});

test('Failed billing restores the button and connection indicator', async () => {
  const h = harness({ failUpdate: true });
  const first = h.submit();
  h.tasks[0]({ exists: () => false });
  await first;
  assert.equal(h.button.disabled, false);
  assert.equal(h.form.dataset.submitting, '');
  assert.equal(h.statuses.at(-1), 'connected');
  assert.match(h.notices[0], /Network failed/);
});

test('Server rule rejects overwriting an existing month marker', () => {
  const rule = databaseRules.schools_platform_v1.schools.$schoolId.billedMonths.$month['.validate'];
  assert.match(rule, /!data\.exists\(\)/);
  assert.match(body, /await update\(ref\(db, `schools_platform_v1\/schools\/\$\{state\.schoolId\}`\), patch\)/);
  assert.match(body, /patch\[`billedMonths\/\$\{monthKey\}`\]/);
});

test('Concurrent month conflict explains that no additional charges were saved', async () => {
  const h = harness({ conflict: true });
  const first = h.submit();
  h.tasks[0]({ exists: () => false });
  await first;
  assert.equal(h.gets.length, 2);
  assert.equal(h.updates.length, 1);
  assert.match(h.notices[0], /billed by another session.*No duplicate charges saved/);
  assert.equal(h.button.disabled, false);
});

test('Tuition and transport are combined in paise before a monthly charge', async () => {
  const h = harness({ students: { child: { monthlyFee: 0.1, transportFee: 0.2, status: 'Active' } } });
  const first = h.submit();
  h.tasks[0]({ exists: () => false });
  await first;
  assert.equal(h.updates.length, 1);
  assert.equal(h.updates[0].values['students/child/feeBalance'].inc, 0.3);
});

for (const fee of ['not-a-number', -100, 0.001, Number.POSITIVE_INFINITY]) {
  test(`Invalid existing monthly fee ${fee} blocks the whole billing batch`, async () => {
    const h = harness({ students: {
      good: { name: 'Pupil A', monthlyFee: 100, status: 'Active' },
      bad: { name: 'Pupil B', monthlyFee: fee, status: 'Active' },
    } });
    await h.submit();
    assert.equal(h.gets.length, 0);
    assert.equal(h.updates.length, 0);
    assert.match(h.notices[0], /Billing stopped: invalid tuition or transport fee for Pupil B/);
  });
}
