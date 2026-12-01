'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const signature = "document.getElementById('formBulkFee').addEventListener('submit', async (e) => {";
const start = html.indexOf(signature);
const end = html.indexOf('\n      });', start + signature.length);
assert.ok(start > -1 && end > start);
const body = html.slice(start + signature.length, end);

function harness(input, approval = true, pending = false) {
  const writes = [], notices = [], confirmations = [], tasks = [];
  const button = { disabled: false };
  const form = { dataset: {}, querySelector: () => button };
  const fields = { bulkFeeClass: { value: '8' }, bulkFeeAmt: { value: input } };
  const context = {
    e: { preventDefault() {}, target: form },
    state: { role: 'admin', schoolId: 'school', connected: true, school: { students: { a: { className: '8', status: 'Active' }, b: { className: '8', status: 'Left' } } } },
    document: { getElementById: (id) => fields[id] },
    toArr: (entries) => Object.entries(entries).map(([key, item]) => ({ ...item, _key: key })),
    window: { confirm: (prompt) => { confirmations.push(prompt); return approval; } },
    db: {}, ref: (_, resource) => resource,
    update: (resource, data) => { writes.push({ resource, data }); return pending ? new Promise((resolve, reject) => tasks.push({ resolve, reject })) : Promise.resolve(); },
    writeAudit: async () => {},
    setSyncPill() {}, closeModal() {},
    showToast: (message) => notices.push(message),
    formatINR: (amount) => `₹${amount}`,
  };
  return { submit: () => vm.runInNewContext(`(async () => { ${body}\n })()`, context), writes, notices, confirmations, tasks, button, form };
}

for (const invalid of ['', ' ', '-12', 'NaN', '1.5', 'Infinity', '999999999999999999999']) {
  test(`Rejects invalid class-wide fee ${JSON.stringify(invalid)}`, async () => {
    const h = harness(invalid);
    await h.submit();
    assert.equal(h.writes.length, 0);
    assert.match(h.notices[0], /valid non-negative whole-rupee/);
  });
}

test('Canceling zero-fee confirmation leaves student fees unchanged', async () => {
  const h = harness('0', false);
  await h.submit();
  assert.equal(h.writes.length, 0);
  assert.equal(h.confirmations.length, 1);
  assert.match(h.confirmations[0], /all 1 active students/);
});

test('Explicitly approved zero-fee applies to active students only', async () => {
  const h = harness('0', true);
  await h.submit();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].data['students/a/monthlyFee'], 0);
  assert.equal(h.writes[0].data['students/b/monthlyFee'], undefined);
});

test('Valid positive fee requires no zero-fee confirmation', async () => {
  const h = harness('1200');
  await h.submit();
  assert.equal(h.writes.length, 1);
  assert.equal(h.confirmations.length, 0);
});

test('Repeated class-wide fee submissions save once while in flight', async () => {
  const h = harness('1200', true, true);
  const first = h.submit();
  await h.submit();
  assert.equal(h.writes.length, 1);
  assert.equal(h.button.disabled, true);
  assert.equal(h.form.dataset.submitting, '1');
  h.tasks[0].resolve();
  await first;
  assert.equal(h.button.disabled, false);
  assert.equal(h.form.dataset.submitting, '');
});

test('Rejected bulk update unlocks the form for a retry', async () => {
  const h = harness('1200', true, true);
  const first = h.submit();
  h.tasks[0].reject(Error('Permission denied'));
  await first;
  assert.equal(h.button.disabled, false);
  assert.equal(h.form.dataset.submitting, '');
  assert.match(h.notices[0], /Permission denied/);
});
