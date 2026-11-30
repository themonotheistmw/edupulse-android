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

function harness(options = {}) {
  const state = {
    role: 'admin', user: { uid: 'principal' }, schoolId: 'ABMT-01', connected: true,
    school: { billedMonths: options.alreadyBilled ? { '2026-11': true } : {}, students: { child: { monthlyFee: 100, feeBalance: 0, status: 'Active' } } },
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
    get: (resource) => { gets.push(resource); return new Promise((resolve) => tasks.push(resolve)); },
    update: async (resource, values) => { updates.push({ resource, values }); if (options.failUpdate) throw Error('Network failed'); },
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
