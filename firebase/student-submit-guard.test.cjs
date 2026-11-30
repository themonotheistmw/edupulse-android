'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const signature = "document.getElementById('formStudent').addEventListener('submit', async (e) => {";
const start = html.indexOf(signature);
const end = html.indexOf('\n      });', start + signature.length);
assert.ok(start > -1 && end > start);
const body = html.slice(start + signature.length, end);

function harness(options = {}) {
  const fields = {
    stuEditKey: '', stuAdmNo: '', stuName: 'First student', stuClass: '3rd',
    stuGuardian: 'Guardian', stuPhone: '', stuMonthlyFee: '200', stuTransportFee: '0',
    stuArrears: '0', stuStatus: 'Active',
  };
  Object.assign(fields, options.fields || {});
  const button = { disabled: false };
  const form = { dataset: {}, querySelector: () => button };
  const reservations = [], writes = [], notices = [], statuses = [];
  const context = {
    e: { preventDefault() {}, target: form },
    state: { role: 'admin', user: { uid: 'principal' }, connected: true, schoolId: 'ABMT-01', school: { students: options.students || {} } },
    document: { getElementById: (id) => ({ value: fields[id] }) },
    admissionIndexKey: value => String(value || '').toLowerCase(),
    toArr: (value) => Object.entries(value || {}).map(([key, data]) => ({ ...data, _key: key })),
    assertNoLinkedParentLogin: async () => {},
    reserveAdmissionNumber: () => new Promise((resolve, reject) => reservations.push({ resolve, reject })),
    releaseOldAdmissionNumber: async () => {},
    db: {}, ref: (_db, resource) => resource,
    set: async (resource, value) => { writes.push({ resource, value }); if (options.failWrite) throw Error('Write denied'); },
    update: async (resource, value) => { writes.push({ resource, value }); },
    writeAudit: async () => {}, closeModal() {},
    showToast: message => notices.push(message), setSyncPill: mode => statuses.push(mode),
  };
  return { submit: () => vm.runInNewContext(`(async () => { ${body}\n })()`, context), button, form, reservations, writes, notices, statuses };
}

test('Double taps on new admission trigger one reservation and one student creation', async () => {
  const h = harness();
  const first = h.submit();
  await h.submit();
  assert.equal(h.reservations.length, 1);
  assert.equal(h.button.disabled, true);
  assert.equal(h.form.dataset.submitting, '1');
  h.reservations[0].resolve(null);
  await first;
  assert.equal(h.writes.length, 1);
  assert.match(h.writes[0].resource, /\/students\/stu_/);
  assert.equal(h.button.disabled, false);
  assert.equal(h.statuses.at(-1), 'connected');
});

test('Failed student creation restores form submit and connection indicator', async () => {
  const h = harness({ failWrite: true });
  const first = h.submit();
  h.reservations[0].resolve(null);
  await first;
  assert.equal(h.button.disabled, false);
  assert.equal(h.form.dataset.submitting, '');
  assert.match(h.notices[0], /Write denied/);
  assert.equal(h.statuses.at(-1), 'connected');
});

for (const invalid of ['', '-10', 'not-a-fee', 'Infinity', '1.001', '999999999999999999']) {
  test(`Invalid tuition fee ${JSON.stringify(invalid)} never reserves or creates a pupil`, async () => {
    const h = harness({ fields: { stuMonthlyFee: invalid } });
    await h.submit();
    assert.equal(h.reservations.length, 0);
    assert.equal(h.writes.length, 0);
    assert.equal(h.button.disabled, false);
    assert.match(h.notices[0], /Tuition fee: enter a non-negative amount/);
  });
}

test('Invalid transport fee or opening arrears cannot silently become zero', async () => {
  for (const field of ['stuTransportFee', 'stuArrears']) {
    const h = harness({ fields: { [field]: '-50' } });
    await h.submit();
    assert.equal(h.reservations.length, 0);
    assert.equal(h.writes.length, 0);
  }
});

test('Valid two-decimal fees and opening arrears retain paise precision', async () => {
  const h = harness({ fields: { stuMonthlyFee: '200.25', stuTransportFee: '35.50', stuArrears: '0.01' } });
  const first = h.submit();
  h.reservations[0].resolve(null);
  await first;
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].value.monthlyFee, 200.25);
  assert.equal(h.writes[0].value.transportFee, 35.5);
  assert.equal(h.writes[0].value.feeBalance, 0.01);
  assert.match(html, /id="stuMonthlyFee"[^>]*step="0\.01"/);
});

test('Editing a legacy student keeps existing non-cent balance and unchanged legacy fees', async () => {
  const existing = { id: 'existing', name: 'Original', monthlyFee: 199.999, transportFee: 0,
    feeBalance: 12.3456, status: 'Active', admNo: '', admNoKey: '' };
  const h = harness({
    fields: { stuEditKey: 'existing', stuMonthlyFee: '199.999', stuTransportFee: '0', stuArrears: '12.3456' },
    students: { existing },
  });
  const first = h.submit();
  h.reservations[0].resolve(null);
  await first;
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].value.feeBalance, undefined);
  assert.equal(h.writes[0].value.monthlyFee, undefined);
  assert.equal(h.writes[0].value.transportFee, undefined);
  assert.equal(h.writes[0].value.name, 'First student');
});

test('Editing a student can still update a valid tuition fee without rewriting the current balance', async () => {
  const existing = { id: 'existing', name: 'Original', monthlyFee: 100, transportFee: 0,
    feeBalance: 12.3456, status: 'Active', admNo: '', admNoKey: '' };
  const h = harness({ fields: { stuEditKey: 'existing', stuMonthlyFee: '250.50', stuArrears: '12.3456' }, students: { existing } });
  const first = h.submit();
  h.reservations[0].resolve(null);
  await first;
  assert.equal(h.writes[0].value.monthlyFee, 250.5);
  assert.equal(h.writes[0].value.feeBalance, undefined);
});
