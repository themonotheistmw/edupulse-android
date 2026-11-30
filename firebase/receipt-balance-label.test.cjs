'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function shareReceiptPngWhatsApp(stu, pay, voided = false) {');
const end = html.indexOf('    function openReceiptsModal(stuKey)', start);
assert.ok(start >= 0 && end > start);

test('Older receipt shows current balance with generation date, not historical balance', () => {
  const drawings = [], shares = [];
  const ctx = { fillRect() {}, strokeRect() {}, fillText: (value) => drawings.push(String(value)) };
  const canvas = { getContext: () => ctx, toDataURL: () => 'data:image/png;base64,YWJj' };
  const context = {
    state: { school: { name: 'School' } },
    document: { getElementById: () => canvas },
    window: { AndroidBridge: { shareImageToWhatsApp: (...args) => shares.push(args) } },
    todayIST: () => '2026-11-30', formatINR: (amount) => 'Rs ' + amount,
    showToast() {},
  };
  vm.runInNewContext(html.slice(start, end) + `\nshareReceiptPngWhatsApp(
    {name:'Student',className:'3rd',feeBalance:500},
    {type:'PAYMENT',receiptNo:'R1',amountPaise:10000,paidDate:'2026-10-01'}
  )`, context);
  assert.ok(drawings.includes('Current Balance'));
  assert.ok(drawings.includes('Rs 500 (as of 2026-11-30)'));
  assert.ok(!drawings.some((line) => line.includes('Remaining Balance')));
  assert.equal(shares.length, 1);
  assert.match(shares[0][2], /Current Balance \(as of 2026-11-30\): Rs 500/);
  assert.match(shares[0][2], /Payment Date: 2026-10-01/);
});
