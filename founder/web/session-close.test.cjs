'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { prepareSessionClose } = require('./session-close.js');

function baseline() {
  return {
    academicSession: '2026-27',
    students: {
      junior: { name: 'Junior', className: '3rd', status: 'Active', feeBalance: 45 },
      senior: { name: 'Senior', className: '5th', status: 'Active', feeBalance: 10 },
    },
    marks: { junior: { F1: { Math: 15 } }, senior: { F1: { Math: 18 } } },
    payments: { junior: { p01: { amountPaise: 10000 } } },
  };
}
const classes = ['3rd', '4th', '5th'];
const choices = { junior: 'Promote', senior: 'Graduate' };
const close = (school = baseline(), opts = {}) => prepareSessionClose(
  school, '2026-27', '2027-28', opts.last || '5th', opts.choices || choices,
  opts.classes || classes, 'founder', 1796030460000);

test('Valid rollover archives old school, promotes junior and graduates terminal pupil without changing fees', () => {
  const old = baseline();
  const reviewed = close(old);
  assert.equal(reviewed.students.junior.className, '4th');
  assert.equal(reviewed.students.junior.feeBalance, 45);
  assert.equal(reviewed.students.senior.status, 'Left');
  assert.equal(reviewed.students.senior.leavingReason, 'Graduate');
  assert.equal(reviewed.archives['2026-27'].students.junior.className, '3rd');
  assert.equal(reviewed.archives['2026-27'].payments.junior.p01.amountPaise, 10000);
  assert.equal(reviewed.marks, null);
  assert.equal(old.students.junior.className, '3rd');
});

test('Repeated close cannot advance a class twice', () => {
  const reviewed = close();
  assert.throws(() => close(reviewed), /already archived or does not match/);
});

for (const invalid of [[], ['3rd', '3rd', '5th'], ['3rd', '', '5th'], '3rd,4th,5th']) {
  test(`Rejects malformed class sequence ${JSON.stringify(invalid)}`, () => {
    assert.throws(() => close(baseline(), { classes: invalid }), /class sequence/);
  });
}

test('Refuses to close with any active pupil in a class not offered by the school', () => {
  const school = baseline();
  school.students.junior.className = 'Unknown';
  assert.throws(() => close(school, { choices: { junior: 'Retain', senior: 'Graduate' } }), /outside the reviewed school class sequence/);
});

test('Refuses to close when an active pupil is above the selected terminal class', () => {
  assert.throws(() => close(baseline(), { last: '4th', choices: { junior: 'Promote', senior: 'Retain' } }), /outside the reviewed school class sequence/);
});

test('Consecutive year labels advance by exactly one academic year', () => {
  const school = baseline();
  assert.equal(close(school).academicSession, '2027-28');
  for (const nextYear of ['2026-27', '2025-26', '2028-29', '2027-29', '2027', '2030-31']) {
    assert.throws(() => prepareSessionClose(school, '2026-27', nextYear, '5th', choices, classes, 'founder', 1),
      /consecutive academic sessions|two different valid session names/);
  }
});

test('Custom non-year session names remain supported when both names use the same scheme', () => {
  const school = baseline();
  school.academicSession = 'Term Alpha';
  assert.equal(prepareSessionClose(school, 'Term Alpha', 'Term Beta', '5th', choices, classes, 'founder', 1).academicSession, 'Term Beta');
});
