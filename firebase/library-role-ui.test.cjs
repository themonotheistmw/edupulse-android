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
const moduleText = html.slice(start, end);

function render(role) {
  const main = { innerHTML: '', querySelectorAll: () => [] };
  const state = {
    role,
    school: {
      libraryBooks: { book1: { title: 'Sample Book', author: 'Sample Author' } },
      libraryIssues: { issue1: { status: 'Issued', bookTitle: 'Sample Book', studentName: 'Student A', dueDate: '2026-12-02' } },
      students: { stu1: { name: 'Student A', className: '3rd', status: 'Active' } },
    },
  };
  const context = {
    main, state, todayIST: () => '2026-11-30',
    toArr: (records) => Object.entries(records || {}).map(([key, value]) => ({ _key: key, ...value })),
    esc: (value) => String(value ?? ''),
    bindBackCampus() {}, document: { getElementById: () => null },
  };
  vm.runInNewContext(moduleText + `\nrenderLibraryModule(main, '', ${role === 'admin'})`, context);
  return main.innerHTML;
}

test('Teacher can view book catalog and issued books without denied write controls', () => {
  const result = render('teacher');
  assert.match(result, /Library Catalog \(1\)/);
  assert.match(result, /Sample Book|Sample Author/);
  assert.match(result, /Issued &amp; Returned Books \(1\)/);
  assert.doesNotMatch(result, /id="formAddBook"|id="formIssueBook"|data-ret-bk=/);
  assert.match(html, /desc: 'View books & borrowing status'/);
});

test('Principal retains book creation, issue, and return controls', () => {
  const result = render('admin');
  assert.match(result, /id="formAddBook"/);
  assert.match(result, /id="formIssueBook"/);
  assert.match(result, /data-ret-bk="issue1"/);
});

test('Library write listeners retain Principal role guard', () => {
  assert.equal((moduleText.match(/if \(!isAdmin \|\| state\.role !== 'admin'\) return;/g) || []).length, 3);
});
