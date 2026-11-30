'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');

function harness(formName) {
  const signature = `document.getElementById('${formName}')?.addEventListener('submit', async (e) => {`;
  const start = html.indexOf(signature);
  const end = html.indexOf('\n      });', start + signature.length);
  assert.ok(start > -1 && end > start, `${formName} handler must be present`);
  const body = html.slice(start + signature.length, end);
  const button = { disabled: false };
  const form = { dataset: {}, querySelector: () => button, reset() {} };
  const values = { expCat: 'Transport', expAmt: '300', expTitle: 'Fuel', lgAmt: '400', lgKind: 'DEBIT', lgMode: 'Cash', lgCat: 'Supplies', lgDate: '2026-11-30', lgTitle: 'Chalk' };
  const tasks = [], writes = [], notices = [];
  const context = {
    e: { preventDefault() {}, target: form },
    state: { schoolId: 'school', user: { uid: 'accountant' }, displayName: 'Accountant' },
    document: { getElementById: (key) => ({ value: values[key] }) },
    db: {}, ref: (_, resource) => resource,
    set: (resource, data) => { writes.push({ resource, data }); return new Promise((resolve, reject) => tasks.push({ resolve, reject })); },
    writeAudit: async () => {}, todayIST: () => '2026-11-30',
    showToast: (message) => notices.push(message),
  };
  return { submit: () => vm.runInNewContext(`(async () => { ${body}\n })()`, context), button, form, tasks, writes, notices };
}

for (const formName of ['formAddExp', 'formAddLedger']) {
  test(`${formName} blocks repeat submissions and unlocks after success`, async () => {
    const h = harness(formName);
    const first = h.submit();
    await h.submit();
    assert.equal(h.writes.length, 1);
    assert.equal(h.form.dataset.submitting, '1');
    assert.equal(h.button.disabled, true);
    h.tasks[0].resolve();
    await first;
    assert.equal(h.form.dataset.submitting, '');
    assert.equal(h.button.disabled, false);
  });

  test(`${formName} unlocks after a database failure`, async () => {
    const h = harness(formName);
    const first = h.submit();
    h.tasks[0].reject(Error('Write rejected'));
    await first;
    assert.equal(h.button.disabled, false);
    assert.equal(h.form.dataset.submitting, '');
    assert.match(h.notices[0], /Write rejected/);
  });
}
