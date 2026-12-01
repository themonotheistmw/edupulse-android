'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function renderFees(main) {');
const end = html.indexOf('    function shareReceiptPngWhatsApp(', start);
assert.ok(start >= 0 && end > start);

function reminderSession(role, popupResult) {
  let resolveNotice;
  const events = [], messages = [], urls = [];
  const notice = new Promise((resolve) => { resolveNotice = resolve; });
  const state = {
    role, user: { uid: 'principal-1' }, schoolId: 'ABMT-01', feeClass: 'ALL', feeFilter: 'ALL',
    school: {
      name: 'School',
      students: { one: { name: 'Student', className: '3rd', guardian: 'Parent', phone: '9876543210', feeBalance: 120 } },
      payments: {},
    },
  };
  let onReminder;
  const main = {
    innerHTML: '',
    querySelectorAll: (selector) => selector === '[data-remind]' ? [{
      dataset: { remind: 'one' }, addEventListener: (_event, callback) => { onReminder = callback; },
    }] : [],
  };
  const context = {
    main, state, CLASSES: ['3rd'],
    toArr: (items) => Object.entries(items || {}).map(([key, value]) => ({ _key: key, ...value })),
    esc: (value) => String(value ?? ''), formatINR: (value) => '₹' + value,
    document: { getElementById: () => null },
    db: {}, ref: (_db, route) => route,
    set: () => { events.push('notice-started'); return notice; },
    todayIST: () => '2026-11-30', timeIST: () => '09:00 IST',
    showToast: (message) => messages.push(message),
    copyText: (message) => { events.push('fallback-copied'); messages.push(message); },
    window: { open: (url) => { events.push('whatsapp-open'); urls.push(url); return popupResult; } },
  };
  vm.runInNewContext(html.slice(start, end) + '\nrenderFees(main)', context);
  return { events, messages, urls, remind: () => onReminder(), resolveNotice };
}

test('Principal opens WhatsApp during the tap, before the in-app notice awaits Firebase', async () => {
  const session = reminderSession('admin', {});
  const pending = session.remind();
  assert.deepEqual(session.events, ['notice-started', 'whatsapp-open']);
  assert.match(session.urls[0], /^https:\/\/wa\.me\/919876543210\?text=/);
  assert.ok(!session.messages.some((message) => /notice sent/.test(message)), 'Must not claim delivery early');
  session.resolveNotice();
  await pending;
  assert.ok(session.messages.some((message) => message.includes('In-app fee notice sent')));
});

test('A blocked popup copies the reminder, while accountant attempts no private notice', async () => {
  const session = reminderSession('accountant', null);
  await session.remind();
  assert.deepEqual(session.events, ['whatsapp-open', 'fallback-copied']);
  assert.ok(session.messages.some((message) => message.includes('No in-app notice was sent')));
});
