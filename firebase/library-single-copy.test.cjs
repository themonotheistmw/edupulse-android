'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function renderLibraryModule(main, backBar, isAdmin) {');
const end = html.indexOf('    function renderPtmGateModule(', start);
assert.ok(start >= 0 && end > start);

function harness(initialIssue = null) {
  let onSubmit;
  const button = { disabled: false }, writes = [], notices = [], tasks = [];
  const form = {
    dataset: {},
    addEventListener: (_event, callback) => { onSubmit = callback; },
    querySelector: () => button,
  };
  const state = {
    role: 'admin', schoolId: 'ABMT-01',
    school: {
      libraryBooks: { book1: { title: 'Single Copy', author: 'Author' } },
      students: { pupil1: { name: 'Student A', className: '3rd' } },
      libraryIssues: initialIssue ? { older: initialIssue } : {},
    },
  };
  const fields = { issBook: 'book1', issStu: 'pupil1', issDue: '2026-12-10' };
  const context = {
    state, main: { innerHTML: '', querySelectorAll: () => [] },
    document: { getElementById: (key) => key === 'formIssueBook' ? form : key in fields ? { value: fields[key] } : null },
    toArr: (data) => Object.entries(data || {}).map(([key, value]) => ({ ...value, _key: key })),
    esc: (value) => String(value ?? ''), todayIST: () => '2026-11-30', bindBackCampus() {},
    db: {}, ref: (_db, resource) => resource,
    set: (resource, payload) => { writes.push({ resource, payload }); return new Promise((resolve, reject) => tasks.push({ resolve, reject })); },
    showToast: (message) => notices.push(message),
  };
  vm.runInNewContext(html.slice(start, end) + "\nrenderLibraryModule(main, '', true)", context);
  const submit = () => onSubmit({ preventDefault() {}, target: form });
  return { submit, state, button, form, writes, notices, tasks };
}

test('Book and student IDs come from selected keys; double tap posts only once', async () => {
  const h = harness();
  const first = h.submit();
  await h.submit();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].payload.bookId, 'book1');
  assert.equal(h.writes[0].payload.studentId, 'pupil1');
  assert.equal(h.button.disabled, true);
  h.tasks[0].resolve();
  await first;
  assert.equal(h.button.disabled, false);
  await h.submit();
  assert.equal(h.writes.length, 1, 'Successful issue must be recognized before live subscription refreshes');
  assert.match(h.notices.at(-1), /already issued/);
});

test('An outstanding issue blocks a second student issue for the same book', async () => {
  const h = harness({ bookId: 'book1', bookTitle: 'Single Copy', studentName: 'Another Student', status: 'Issued' });
  await h.submit();
  assert.equal(h.writes.length, 0);
  assert.match(h.notices[0], /Mark it returned/);
});

test('A returned book can be issued again', async () => {
  const h = harness({ bookId: 'book1', status: 'Returned' });
  const pending = h.submit();
  assert.equal(h.writes.length, 1);
  h.tasks[0].resolve();
  await pending;
});

test('A unique legacy book issue without bookId is still protected by its title', async () => {
  const h = harness({ bookTitle: 'Single Copy', studentName: 'Old Student', status: 'Issued' });
  await h.submit();
  assert.equal(h.writes.length, 0);
});

test('Failed save does not leave an optimistic issue or locked form', async () => {
  const h = harness();
  const pending = h.submit();
  h.tasks[0].reject(new Error('Permission denied'));
  await pending;
  assert.equal(Object.keys(h.state.school.libraryIssues).length, 0);
  assert.equal(h.button.disabled, false);
  assert.equal(h.form.dataset.submitting, '');
});
