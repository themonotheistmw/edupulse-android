'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const signature = "document.getElementById('formPay').addEventListener('submit', async (e) => {";
const start = html.indexOf(signature);
const end = html.indexOf('\n      });', start + signature.length);
assert.ok(start > -1 && end > start);
const body = html.slice(start + signature.length, end);

function harness({ due = 100, amount = '150', type = 'PAYMENT', allow = false } = {}) {
  const fields = { payStuKey: 'pupil', payRupees: amount, payType: type, payMode: 'Cash', payCategory: 'Tuition', payNote: '' };
  const button = { disabled: false }, prompts = [], posted = [], notices = [];
  const context = {
    e: { preventDefault() {}, target: {} },
    document: { getElementById: id => id === 'btnPaySubmit' ? button : { value: fields[id] } },
    state: { schoolId: 'ABMT-01', role: 'admin', user: { uid: 'principal' }, school: { students: { pupil: { name: 'Student', feeBalance: due } } } },
    founderWorkspace: false,
    window: { confirm: message => { prompts.push(message); return allow; } },
    formatINR: amount => `₹${amount}`, todayIST: () => '2026-11-30',
    postSchoolFee: async (_db, _school, _id, request) => { posted.push(request); return 'ABMT-101'; },
    feeRequest: (_form, _db, request) => request,
    writeAudit: async () => {}, scheduleAutoSheetSync() {}, db: {}, closeModal() {}, setSyncPill() {},
    showToast: message => notices.push(message),
  };
  return { submit: () => vm.runInNewContext(`(async () => { ${body}\n })()`, context), prompts, posted, notices, button };
}

test('Excess payment requires explicit explanation and confirmation', async () => {
  const h = harness();
  await h.submit();
  assert.equal(h.prompts.length, 1);
  assert.match(h.prompts[0], /₹50 more than the current dues/);
  assert.match(h.prompts[0], /will not automatically credit future monthly bills/);
  assert.equal(h.posted.length, 0);
});

test('Approved excess payment still records the full amount as payment', async () => {
  const h = harness({ allow: true });
  await h.submit();
  assert.equal(h.posted.length, 1);
  assert.equal(h.posted[0].type, 'PAYMENT');
  assert.equal(h.posted[0].amountPaise, 15000);
});

test('Payment equal to dues does not require an unnecessary overpayment warning', async () => {
  const h = harness({ amount: '100' });
  await h.submit();
  assert.equal(h.prompts.length, 0);
  assert.equal(h.posted.length, 1);
});

test('Waivers exceeding current dues never create misleading financial entries', async () => {
  const h = harness({ amount: '150', type: 'WAIVER' });
  await h.submit();
  assert.equal(h.prompts.length, 0);
  assert.equal(h.posted.length, 0);
  assert.match(h.notices[0], /waiver cannot exceed the current outstanding balance/);
});

test('Corrupted or negative current balances block fee postings until review', async () => {
  for (const due of [Number.NaN, -5, Number.POSITIVE_INFINITY]) {
    const h = harness({ due, amount: '25' });
    await h.submit();
    assert.equal(h.posted.length, 0);
    assert.match(h.notices[0], /Review this student’s stored fee balance/);
  }
});
