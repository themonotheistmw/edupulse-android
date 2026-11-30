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

function harness(input, approval = true) {
  const writes = [], notices = [], confirmations = [];
  const fields = { bulkFeeClass: { value: '8' }, bulkFeeAmt: { value: input } };
  const context = {
    e: { preventDefault() {} },
    state: { role: 'admin', schoolId: 'school', school: { students: { a: { className: '8', status: 'Active' }, b: { className: '8', status: 'Left' } } } },
    document: { getElementById: (id) => fields[id] },
    toArr: (entries) => Object.entries(entries).map(([key, item]) => ({ ...item, _key: key })),
    window: { confirm: (prompt) => { confirmations.push(prompt); return approval; } },
    db: {}, ref: (_, resource) => resource,
    update: async (resource, data) => writes.push({ resource, data }),
    writeAudit: async () => {},
    setSyncPill() {}, closeModal() {},
    showToast: (message) => notices.push(message),
    formatINR: (amount) => `₹${amount}`,
  };
  return { submit: () => vm.runInNewContext(`(async () => { ${body}\n })()`, context), writes, notices, confirmations };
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
