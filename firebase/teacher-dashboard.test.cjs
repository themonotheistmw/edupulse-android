'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const schoolHtml = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = schoolHtml.indexOf('    function renderTeacherHome(main) {');
const stop = schoolHtml.indexOf('      const sub = state.teacherSubView', start);
assert.ok(start >= 0 && stop > start, 'Teacher Dashboard computation must exist');
const compute = schoolHtml.slice(start, stop) + '\n      return { myPeriods, mySlips };\n    }';

function calculate(displayName, teacherName, salaryName) {
  const state = {
    user: { uid: 'teacher-uid' },
    displayName,
    school: {
      staffCheckins: {},
      timetable: { '3rd': { Mon: { '1': { teacher: teacherName, subject: 'Math' } } } },
      payroll: { slipA: { staffName: salaryName, netPaid: 1000 } },
    },
  };
  class Monday extends Date { getDay() { return 1; } }
  const toArr = (records) => Object.entries(records || {}).map(([key, value]) => ({ _key: key, ...value }));
  const fn = vm.runInNewContext(compute + '\nrenderTeacherHome', {
    state, Date: Monday, CLASSES: ['3rd'],
    todayIST: () => '2026-11-30',
    toArr, checkinDisplayDate: () => '',
  });
  return fn(null);
}

test('Teacher Dashboard loads populated timetable and salary records without crashing', () => {
  const result = calculate('Mehraj Hasan Wani', 'Mehraj Hasan Wani', 'Mehraj Hasan Wani');
  assert.equal(result.myPeriods.length, 1);
  assert.equal(result.myPeriods[0].subject, 'Math');
  assert.equal(result.mySlips.length, 1);
});

test('Teacher Dashboard excludes another staff member’s timetable and salary records', () => {
  const result = calculate('Mehraj Hasan Wani', 'Other Teacher', 'Other Teacher');
  assert.equal(result.myPeriods.length, 0);
  assert.equal(result.mySlips.length, 0);
});

test('Teacher Dashboard handles missing display names without a reference error', () => {
  const result = calculate('', 'Other Teacher', 'Other Teacher');
  assert.equal(result.myPeriods.length, 0);
  assert.equal(result.mySlips.length, 0);
});
