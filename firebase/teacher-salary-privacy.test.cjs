'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function renderTeacherHome(main) {');
const end = html.indexOf('    function renderStudents(main) {', start);
assert.ok(start > -1 && end > start);
const teacherHome = html.slice(start, end);

function render(view) {
  const main = { innerHTML: '', querySelectorAll: () => [] };
  const state = {
    teacherSubView: view, displayName: 'Teacher A', role: 'teacher',
    user: { uid: 'teacher-1' }, school: {
      name: 'Test School', staffCheckins: {}, timetable: {},
      payroll: { entry: { _key: 'entry', staffName: 'Teacher B', netPaid: 12345, month: '2026-11' } },
    },
  };
  const context = {
    main, state, CLASSES: ['1'],
    toArr: (value) => Object.values(value || {}),
    todayIST: () => '2026-11-30',
    checkinDisplayDate: () => '', checkinDisplayTime: () => '',
    esc: (value) => String(value ?? ''),
    document: { getElementById: () => null },
  };
  vm.runInNewContext(teacherHome + '\nrenderTeacherHome(main)', context);
  return main.innerHTML;
}

test('Teacher hub does not claim a slip count from unreadable payroll data', () => {
  const output = render('hub');
  assert.match(output, /Request a copy from your Principal/);
  assert.doesNotMatch(output, /slips available|12345|Teacher B/);
});

test('Teacher slip screen accurately explains restricted salary access', () => {
  const output = render('salary');
  assert.match(output, /Salary records are private/);
  assert.match(output, /request your salary slip directly from your Principal/);
  assert.doesNotMatch(output, /No salary slips issued yet|Slip PNG|12345|Teacher B/);
});

test('Teacher view never reads payroll or uses name matching as payroll authorization', () => {
  assert.doesNotMatch(teacherHome, /state\.school\.payroll|mySlips|data-tch-slip/);
  assert.match(html, /if \(state\.role === 'admin' \|\| state\.role === 'accountant'\) bind\('payroll', 'payroll'\)/);
  assert.match(html, /Salary Slips History \(\$\{payroll\.length\}\)/);
});
