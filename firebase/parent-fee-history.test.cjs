'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function renderParentFees(main) {');
const end = html.indexOf('    // ===================== GLOBAL EVENTS', start);
assert.ok(start >= 0 && end > start);

function render(payments) {
  const main = { innerHTML: '' };
  const state = { studentId: 'child', school: { students: { child: { feeBalance: 240 } }, payments: { child: payments } } };
  vm.runInNewContext(html.slice(start, end) + '\nrenderParentFees(main)', {
    main, state,
    toArr: (value) => Object.entries(value || {}).map(([key, data]) => ({ ...data, _key: key })),
    formatINR: (value) => `Rs ${value}`,
    esc: (value) => String(value ?? ''),
  });
  return main.innerHTML;
}

test('Parent fee history distinguishes reversed, voided, waived and active entries', () => {
  const markup = render({
    old: { type: 'PAYMENT', receiptNo: 'R1', amountPaise: 10000, paidDate: '2026-11-10' },
    reversed: { type: 'REVERSAL', originalId: 'old', receiptNo: 'REV-R1', amountPaise: 10000, paidDate: '2026-11-11' },
    waiver: { type: 'WAIVER', receiptNo: 'W1', amountPaise: 5000 },
    new: { type: 'PAYMENT', receiptNo: 'R2', amountPaise: 2500 },
  });
  assert.match(markup, /R1 · VOIDED/);
  assert.match(markup, /Voided payment/);
  assert.match(markup, /Non-cash waiver/);
  assert.match(markup, /Reversal/);
  assert.match(markup, /text-rose-600[^>]*>−Rs 100/);
  assert.match(markup, /R2/);
  assert.match(markup, /Current Balance/);
});

test('Legacy payments without a type remain recognized as payments', () => {
  const markup = render({ old: { receiptNo: 'LEGACY', amountPaise: 2000 } });
  assert.match(markup, /LEGACY/);
  assert.match(markup, /· Payment/);
});
