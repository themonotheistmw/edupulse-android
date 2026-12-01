'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function openReceiptsModal(stuKey) {');
const end = html.indexOf('    function renderAttendance(main)', start);
assert.ok(start >= 0 && end > start);

function screen(withReversal = false) {
  const payments = { original: { type: 'PAYMENT', receiptNo: 'R-001', paidDate: '2026-11-25', amountPaise: 1000 } };
  if (withReversal) payments.rev_original = { type: 'REVERSAL', originalId: 'original', receiptNo: 'REV-R-001', amountPaise: 1000 };
  const handlers = { share: [], void: [] }, notices = [];
  const body = {
    innerHTML: '',
    querySelectorAll(selector) {
      const button = { dataset: { waRcp: '0', voidRcp: '0' }, addEventListener: (_event, callback) => {
        handlers[selector === '[data-wa-rcp]' ? 'share' : 'void'].push(callback);
      } };
      return [button];
    },
  };
  const state = { role: 'admin', school: { name: 'School', students: { student: { name: 'Student', className: '3rd' } }, payments: { student: payments } } };
  const context = {
    state, document: { getElementById: () => body },
    toArr: (value) => Object.entries(value || {}).map(([key, data]) => ({ ...data, _key: key })),
    esc: (value) => String(value ?? ''), formatINR: (value) => '₹' + value,
    openModal() {}, closeModal() {},
    showToast: (message) => notices.push(message),
    shareReceiptPngWhatsApp() { throw Error('Voided receipt must not reach sharing'); },
  };
  vm.runInNewContext(html.slice(start, end) + "\nopenReceiptsModal('student')", context);
  return { body, payments, handlers, notices };
}

test('Voided payment is visibly marked and has no active PNG or repeat-Void controls', () => {
  const result = screen(true);
  assert.match(result.body.innerHTML, /R-001 · VOIDED/);
  assert.doesNotMatch(result.body.innerHTML, /data-wa-rcp=|data-void-rcp=|data-print-rcp=/);
  assert.match(result.body.innerHTML, /REV-R-001/);
});

test('Normal payment retains WhatsApp PNG and Void controls', () => {
  const result = screen();
  assert.match(result.body.innerHTML, /data-wa-rcp="0"/);
  assert.match(result.body.innerHTML, /data-print-rcp="0"/);
  assert.match(result.body.innerHTML, /data-void-rcp="0"/);
});

test('An already open receipt modal rechecks fresh reversal state before sharing', () => {
  const result = screen();
  result.payments.rev_original = { type: 'REVERSAL', originalId: 'original', receiptNo: 'REV-R-001' };
  assert.doesNotThrow(() => result.handlers.share[0]());
  assert.match(result.notices[0], /voided and cannot be shared/);
});

test('The image generator refuses explicit voided and non-payment entries', () => {
  const generator = html.slice(html.indexOf('    function shareReceiptPngWhatsApp('), start);
  const warnings = [];
  vm.runInNewContext(generator + "\nshareReceiptPngWhatsApp({}, {type:'PAYMENT'}, true); shareReceiptPngWhatsApp({}, {type:'REVERSAL'}, false)", {
    showToast: (message) => warnings.push(message),
  });
  assert.equal(warnings.length, 2);
});
