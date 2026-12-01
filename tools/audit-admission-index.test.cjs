'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeAdmissionNumber, auditSchoolExport } = require('./audit-admission-index.cjs');

function exported(school) {
  return { formatVersion: 1, schoolCode: 'ABMT-01', exportedAt: '2026-11-30T00:00:00Z', school };
}

test('matches the admission-number normalization used by the School and Founder editors', () => {
  assert.equal(normalizeAdmissionNumber(' AB-001 '), 'ab001');
  assert.equal(normalizeAdmissionNumber('a/b 001'), 'ab001');
  assert.equal(normalizeAdmissionNumber(''), '');
});

test('a valid export with one assigned and one blank admission number is clean', () => {
  const input = exported({
    students: {
      stuA: { name: 'Fictitious Student', admNo: 'A-001', admNoKey: 'a001' },
      stuB: { admNo: '', admNoKey: '' },
    },
    admissionNumberIndex: { a001: 'stuA' },
  });
  const before = JSON.stringify(input);
  const result = auditSchoolExport(input);
  assert.deepEqual(result.summary, { studentsChecked: 2, reservationsChecked: 1, parentRolesChecked: 0, issuesFound: 0 });
  assert.deepEqual(result.issues, []);
  assert.equal(JSON.stringify(input), before, 'audit must never modify the input');
  assert.match(result.limitations[0], /Parent roles not checked/);
});

test('detects duplicate normalized numbers, missing indexes and stale student keys', () => {
  const result = auditSchoolExport(exported({
    students: {
      stuA: { admNo: 'AB-001', admNoKey: '' },
      stuB: { admNo: 'ab 001', admNoKey: 'ab001' },
    },
  }));
  const kinds = result.issues.map(x => x.type);
  assert.equal(kinds.filter(x => x === 'missing_reservation').length, 2);
  assert.ok(kinds.includes('student_key_mismatch'));
  assert.ok(kinds.includes('duplicate_admission_number'));
  assert.deepEqual(result.issues.find(x => x.type === 'duplicate_admission_number').studentIds, ['stuA', 'stuB']);
});

test('detects reservations pointing to deleted or differently numbered students', () => {
  const result = auditSchoolExport(exported({
    students: {
      stuA: { admNo: 'A-001', admNoKey: 'a001' },
      stuB: { admNo: '', admNoKey: '' },
    },
    admissionNumberIndex: { a001: 'stuB', oldnumber: 'deletedStudent', obsolete: 'stuA' },
  }));
  const kinds = result.issues.map(x => x.type);
  assert.ok(kinds.includes('wrong_reservation_owner'));
  assert.ok(kinds.includes('outdated_reservation'));
  assert.ok(kinds.includes('orphan_reservation'));
});

test('rejects invalid admission values and inconsistent blank fields', () => {
  const result = auditSchoolExport(exported({
    students: { stuA: { admNo: '----', admNoKey: '' }, stuB: { admNo: '', admNoKey: 'oldkey' } },
  }));
  assert.deepEqual(result.issues.map(x => x.type), ['invalid_admission_number', 'blank_admission_has_key']);
});

test('optional parent-role input checks linked students without claiming Auth verification', () => {
  const roles = {
    parentA: { role: 'parent', schoolId: 'ABMT-01', studentId: 'stuA', admNo: 'A-000' },
    parentB: { role: 'parent', schoolId: 'ABMT-01', studentId: 'deleted', admNo: 'B-001' },
    other: { role: 'parent', schoolId: 'OTHER', studentId: 'deleted', admNo: 'Z-999' },
  };
  const result = auditSchoolExport(exported({
    students: { stuA: { admNo: 'A-001', admNoKey: 'a001' } },
    admissionNumberIndex: { a001: 'stuA' },
  }), roles);
  assert.equal(result.summary.parentRolesChecked, 2);
  assert.deepEqual(result.issues.map(x => x.type), ['parent_role_admission_mismatch', 'orphan_parent_role']);
  assert.match(result.limitations[0], /Authentication emails were not verified/);
});

test('requires the exact Founder export wrapper and rejects malformed collections', () => {
  assert.throws(() => auditSchoolExport({ students: {} }), /Founder Portal school export/);
  assert.throws(() => auditSchoolExport(exported({ students: [] })), /students collection/);
  assert.throws(() => auditSchoolExport(exported({ admissionNumberIndex: [] })), /admissionNumberIndex/);
  assert.throws(() => auditSchoolExport(exported({}), []), /roles data/);
});
