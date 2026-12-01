'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');

function submit(role, fromDate, toDate, reason) {
  const isTeacher = role === 'teacher';
  const formId = isTeacher ? 'formStaffLeave' : 'formParentLeave';
  const source = `document.getElementById('${formId}')?.addEventListener('submit', async (e) => {`;
  const start = html.indexOf(source);
  assert.ok(start > -1);
  const end = html.indexOf(isTeacher ? '\n      });' : '\n        });', start + source.length);
  assert.ok(end > start);
  const body = html.slice(start + source.length, end);
  const values = {
    slFrom: fromDate, slTo: toDate, slReason: reason,
    pLvFrom: fromDate, pLvTo: toDate, pLvReason: reason,
  };
  const writes = [], notices = [];
  const context = {
    state: { role, user: { uid: 'teacher-1' }, displayName: 'Teacher', schoolId: 'ABMT-01', studentId: 'child-1' },
    stu: { name: 'Student', className: '3rd' },
    document: { getElementById: (id) => ({ value: values[id] }) },
    db: {}, ref: (_db, resource) => resource,
    set: async (resource, data) => { writes.push({ resource, data }); },
    showToast: (message, level) => { notices.push({ message, level }); },
    e: { preventDefault() {}, target: { dataset: {}, querySelector: () => ({ disabled: false }), reset() {} } },
  };
  const finished = vm.runInNewContext(`(async () => { ${body}\n })()`, context);
  return finished.then(() => ({ writes, notices }));
}

for (const role of ['teacher', 'parent']) {
  test(`${role} leave rejects an end date before the start date`, async () => {
    const result = await submit(role, '2026-12-10', '2026-12-09', 'Medical');
    assert.equal(result.writes.length, 0);
    assert.match(result.notices[0].message, /end date must be on or after/);
  });

  test(`${role} leave rejects a whitespace-only reason`, async () => {
    const result = await submit(role, '2026-12-10', '2026-12-10', '  ');
    assert.equal(result.writes.length, 0);
    assert.match(result.notices[0].message, /Enter a reason/);
  });

  test(`${role} leave allows a valid one-day request and stores both dates`, async () => {
    const result = await submit(role, '2026-12-10', '2026-12-10', 'Medical');
    assert.equal(result.writes.length, 1);
    assert.equal(result.writes[0].data.fromDate, '2026-12-10');
    assert.equal(result.writes[0].data.toDate, '2026-12-10');
    assert.equal(result.writes[0].data.reason, 'Medical');
    assert.equal(result.writes[0].data.status, 'Pending');
  });
}
