'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function renderHrPayrollModule(main, backBar) {');
const end = html.indexOf('    function renderTransportModule(', start);
assert.ok(start >= 0 && end > start);

function harness(existing = false) {
  const state = {
    schoolId: 'ABMT-01',
    school: {
      staff: { teacher: { name: 'Teacher A', baseSalary: 25000 } },
      payroll: existing ? { prior: { staffId: 'teacher', staffName: 'Teacher A', month: '2026-11', netPaid: 25000 } } : {},
    },
  };
  const button = { disabled: false };
  const form = {
    dataset: {},
    addEventListener: (_event, callback) => { form.submitHandler = callback; },
    querySelector: () => button,
  };
  const values = { payStfId: 'teacher', paySalMonth: '2026-11', paySalBonus: '0', paySalDed: '0', paySalMode: 'Bank' };
  const writes = [], confirms = [], notices = [], tasks = [];
  let confirmResponse = false;
  const context = {
    main: { innerHTML: '', querySelectorAll: () => [] }, state,
    document: { getElementById: (key) => key === 'formPaySalary' ? form : values[key] !== undefined ? { value: values[key] } : null },
    toArr: (data) => Object.entries(data || {}).map(([key, value]) => ({ ...value, _key: key })),
    esc: (value) => String(value ?? ''), formatINR: (value) => '₹' + value,
    todayIST: () => '2026-11-30', bindBackCampus() {},
    db: {}, ref: (_db, resource) => resource,
    set: (resource, payload) => { writes.push({ resource, payload }); return new Promise((resolve, reject) => tasks.push({ resolve, reject })); },
    showToast: (message) => notices.push(message),
    window: { confirm: (message) => { confirms.push(message); return confirmResponse; } },
  };
  vm.runInNewContext(html.slice(start, end) + "\nrenderHrPayrollModule(main, '')", context);
  const submit = () => form.submitHandler({ preventDefault() {}, target: form });
  return { submit, writes, confirms, notices, tasks, button, form, state, setConfirm: (value) => { confirmResponse = value; } };
}

test('Submitting salary twice while saving makes only one write', async () => {
  const h = harness();
  const first = h.submit();
  await h.submit();
  assert.equal(h.writes.length, 1);
  assert.equal(h.button.disabled, true);
  assert.equal(h.form.dataset.submitting, '1');
  h.tasks[0].resolve();
  await first;
  assert.equal(h.button.disabled, false);
  assert.equal(h.form.dataset.submitting, '');
  assert.equal(h.state.lastSalaryPosted.month, '2026-11');
});

test('Existing same-staff same-month salary requires confirmation before an additional payment', async () => {
  const h = harness(true);
  await h.submit();
  assert.equal(h.writes.length, 0);
  assert.match(h.confirms[0], /already recorded/);
  h.setConfirm(true);
  const extra = h.submit();
  assert.equal(h.writes.length, 1);
  h.tasks[0].resolve();
  await extra;
});

test('A successful salary prompts before a second payment, even before sync refresh', async () => {
  const h = harness();
  const first = h.submit();
  h.tasks[0].resolve();
  await first;
  await h.submit();
  assert.equal(h.writes.length, 1);
  assert.equal(h.confirms.length, 1);
});

test('Failed save unlocks the form without recording a completed salary', async () => {
  const h = harness();
  const first = h.submit();
  h.tasks[0].reject(new Error('Permission denied'));
  await first;
  assert.equal(h.button.disabled, false);
  assert.equal(h.form.dataset.submitting, '');
  assert.equal(h.state.lastSalaryPosted, undefined);
  assert.match(h.notices[0], /Permission denied/);
});
