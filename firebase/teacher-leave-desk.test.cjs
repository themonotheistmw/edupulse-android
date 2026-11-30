'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function renderLeavesModule(main, backBar, isAdmin) {');
const end = html.indexOf('    function renderHrPayrollModule(', start);
assert.ok(start > -1 && end > start);

function render(role) {
  const main = { innerHTML: '', querySelectorAll: () => [] };
  const state = {
    role, user: { uid: 'teacher-1' }, schoolId: 'ABMT-01', displayName: 'Teacher A',
    school: {
      studentLeaves: { child: { leave: { id: 'leave', _key: 'leave', studentName: 'PRIVATE CHILD', className: '4', status: 'Pending' } } },
      staffLeaves: { staffLeave: { _key: 'staffLeave', teacherName: 'Teacher A', type: 'Medical', status: 'Pending' } },
    },
  };
  const context = {
    state, document: { getElementById: () => null },
    toArr: (items) => Object.entries(items || {}).map(([key, value]) => ({ ...value, _key: key })),
    esc: (value) => String(value ?? ''),
    todayIST: () => '2026-11-30',
    bindBackCampus() {},
  };
  vm.runInNewContext(html.slice(start, end) + `\nrenderLeavesModule(main, '', ${role === 'admin'});`, { ...context, main });
  return main.innerHTML;
}

test('Teacher can apply for staff leave but cannot see or approve school-wide student leave records', () => {
  const output = render('teacher');
  assert.match(output, /Apply for Staff Leave/);
  assert.match(output, /My Leave Requests \(1\)/);
  assert.doesNotMatch(output, /Student Leave Applications|PRIVATE CHILD|data-stu-lv=|data-stf-lv=/);
});

test('Principal retains student and staff leave approval controls', () => {
  const output = render('admin');
  assert.match(output, /Student Leave Applications \(1\)/);
  assert.match(output, /PRIVATE CHILD/);
  assert.match(output, /data-stu-lv="child\|leave\|Approved"/);
  assert.match(output, /data-stf-lv="staffLeave\|Approved"/);
  assert.doesNotMatch(output, /id="formStaffLeave"/);
});

test('Teacher dashboard and campus tile describe actual leave permissions', () => {
  assert.match(html, /title: isAdmin \? 'Leave Approvals' : 'My Leave Requests'/);
  assert.match(html, /desc: 'Apply & track your leave requests'/);
  assert.match(html, /if \(!isAdmin \|\| state\.role !== 'admin'\) return;/);
});
