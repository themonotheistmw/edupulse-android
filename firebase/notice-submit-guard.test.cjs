'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const signature = "document.getElementById('formSendNotice')?.addEventListener('submit', async (e) => {";
const start = html.indexOf(signature);
const end = html.indexOf('\n        });', start + signature.length);
assert.ok(start > -1 && end > start);
const body = html.slice(start + signature.length, end);

function harness(target = 'GENERAL') {
  const button = { disabled: false };
  const form = { dataset: {}, querySelector: () => button, reset() {} };
  const fields = { noticeTarget: target, noticeTitle: 'Holiday', noticeBody: 'School closed tomorrow' };
  const tasks = [], writes = [], notices = [];
  const context = {
    e: { preventDefault() {}, target: form },
    state: { schoolId: 'school', user: { uid: 'principal' } },
    document: { getElementById: (id) => ({ value: fields[id] }) },
    db: {}, ref: (_, resource) => resource,
    set: (resource, data) => { writes.push({ resource, data }); return new Promise((resolve, reject) => tasks.push({ resolve, reject })); },
    writeAudit: async () => {}, setSyncPill() {},
    todayIST: () => '2026-11-30', timeIST: () => '10:00',
    showToast: (message) => notices.push(message),
  };
  return { submit: () => vm.runInNewContext(`(async () => { ${body}\n })()`, context), button, form, tasks, writes, notices };
}

for (const target of ['GENERAL', 'student01']) {
  test(`Notice to ${target} is saved only once during repeat taps`, async () => {
    const h = harness(target);
    const first = h.submit();
    await h.submit();
    assert.equal(h.writes.length, 1);
    assert.equal(h.button.disabled, true);
    assert.equal(h.form.dataset.submitting, '1');
    assert.ok(h.writes[0].resource.includes(target === 'GENERAL' ? '/notices/' : '/studentNotices/student01/'));
    h.tasks[0].resolve();
    await first;
    assert.equal(h.button.disabled, false);
    assert.equal(h.form.dataset.submitting, '');
  });
}

test('Failed notice publication unlocks form for a retry', async () => {
  const h = harness();
  const first = h.submit();
  h.tasks[0].reject(Error('Offline'));
  await first;
  assert.equal(h.button.disabled, false);
  assert.equal(h.form.dataset.submitting, '');
  assert.match(h.notices[0], /Offline/);
});
