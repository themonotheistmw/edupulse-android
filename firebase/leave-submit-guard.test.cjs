'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');

function harness(formName, dateEnd = '2026-12-03') {
  const signature = `document.getElementById('${formName}')?.addEventListener('submit', async (e) => {`;
  const start = html.indexOf(signature);
  const end = html.indexOf(formName === 'formStaffLeave' ? '\n      });' : '\n        });', start + signature.length);
  assert.ok(start > -1 && end > start, `${formName} handler must exist`);
  const body = html.slice(start + signature.length, end);
  const button = { disabled: false };
  const form = { dataset: {}, querySelector: () => button, reset() {} };
  const fields = { slFrom: '2026-12-01', slTo: dateEnd, slReason: 'Medical appointment', slType: 'Casual', pLvFrom: '2026-12-01', pLvTo: dateEnd, pLvReason: 'Family event' };
  const tasks = [], writes = [], notices = [];
  const context = {
    e: { preventDefault() {}, target: form },
    state: { role: 'teacher', schoolId: 'school', studentId: 'student01', user: { uid: 'teacher01' }, displayName: 'Teacher' },
    stu: { name: 'Student', className: '7th' },
    document: { getElementById: (id) => ({ value: fields[id] }) },
    db: {}, ref: (_, resource) => resource,
    set: (resource, payload) => { writes.push({ resource, payload }); return new Promise((resolve, reject) => tasks.push({ resolve, reject })); },
    showToast: (message) => notices.push(message),
  };
  return { submit: () => vm.runInNewContext(`(async () => { ${body}\n })()`, context), tasks, writes, notices, button, form };
}

for (const formName of ['formStaffLeave', 'formParentLeave']) {
  test(`${formName} rejects repeated taps while pending`, async () => {
    const h = harness(formName);
    const first = h.submit();
    await h.submit();
    assert.equal(h.writes.length, 1);
    assert.equal(h.button.disabled, true);
    assert.equal(h.form.dataset.submitting, '1');
    h.tasks[0].resolve();
    await first;
    assert.equal(h.button.disabled, false);
    assert.equal(h.form.dataset.submitting, '');
  });

  test(`${formName} unlocks after failure`, async () => {
    const h = harness(formName);
    const first = h.submit();
    h.tasks[0].reject(Error('Permission denied'));
    await first;
    assert.equal(h.button.disabled, false);
    assert.equal(h.form.dataset.submitting, '');
    assert.match(h.notices[0], /Permission denied/);
  });

  test(`${formName} still blocks invalid date ranges before locking`, async () => {
    const h = harness(formName, '2026-11-30');
    await h.submit();
    assert.equal(h.writes.length, 0);
    assert.equal(h.button.disabled, false);
    assert.equal(h.form.dataset.submitting, undefined);
    assert.match(h.notices[0], /on or after the start date/);
  });
}
