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
  const button = { disabled: false };
  const form = { dataset: {}, querySelector: () => button };
  const reservations = [], writes = [], notices = [], statuses = [];
  const context = {
    e: { preventDefault() {}, target: form },
    state: { role: 'admin', user: { uid: 'principal' }, connected: true, schoolId: 'ABMT-01', school: { students: {} } },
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
