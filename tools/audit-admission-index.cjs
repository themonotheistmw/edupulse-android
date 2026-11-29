#!/usr/bin/env node
'use strict';

// Offline-only preflight for a Founder Portal "Export selected school" JSON.
// Does not import Firebase, contact a service, or change the export file.
const fs = require('node:fs');

function normalizeAdmissionNumber(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function auditSchoolExport(snapshot, roles = null) {
  if (!record(snapshot) || snapshot.formatVersion !== 1 ||
      typeof snapshot.schoolCode !== 'string' || !snapshot.schoolCode.trim() ||
      !record(snapshot.school)) {
    throw new Error('Expected a Founder Portal school export with formatVersion, schoolCode and school.');
  }
  if (snapshot.school.students != null && !record(snapshot.school.students)) {
    throw new Error('The exported students collection must be an object.');
  }
  if (snapshot.school.admissionNumberIndex != null && !record(snapshot.school.admissionNumberIndex)) {
    throw new Error('The exported admissionNumberIndex must be an object.');
  }
  if (roles !== null && !record(roles)) {
    throw new Error('Optional roles data must be a user_roles JSON object.');
  }

  const students = snapshot.school.students || {};
  const index = snapshot.school.admissionNumberIndex || {};
  const issues = [];
  const ownersByKey = new Map();
  const add = (type, values) => issues.push({ type, ...values });

  for (const [studentId, student] of Object.entries(students)) {
    if (!record(student)) {
      add('invalid_student_record', { studentId });
      continue;
    }
    const admission = String(student.admNo ?? '').trim();
    const key = normalizeAdmissionNumber(admission);
    const storedKey = student.admNoKey ?? '';
    if (!admission) {
      if (storedKey !== '') add('blank_admission_has_key', { studentId });
      continue;
    }
    if (!key) {
      add('invalid_admission_number', { studentId });
      continue;
    }
    const owners = ownersByKey.get(key) || [];
    owners.push(studentId);
    ownersByKey.set(key, owners);
    if (storedKey !== key) add('student_key_mismatch', { studentId, key });
    if (!Object.hasOwn(index, key)) add('missing_reservation', { studentId, key });
    else if (index[key] !== studentId) add('wrong_reservation_owner', { studentId, key, indexedOwner: index[key] });
  }

  for (const [key, studentIds] of ownersByKey) {
    if (studentIds.length > 1) add('duplicate_admission_number', { key, studentIds });
  }
  for (const [key, indexedOwner] of Object.entries(index)) {
    if (typeof indexedOwner !== 'string' || !record(students[indexedOwner])) {
      add('orphan_reservation', { key, indexedOwner });
    } else if (normalizeAdmissionNumber(students[indexedOwner].admNo) !== key) {
      add('outdated_reservation', { key, indexedOwner });
    }
  }

  let parentRolesChecked = 0;
  if (roles !== null) {
    for (const [uid, role] of Object.entries(roles)) {
      if (!record(role) || role.role !== 'parent' || role.schoolId !== snapshot.schoolCode) continue;
      parentRolesChecked++;
      const student = students[role.studentId];
      if (!record(student)) {
        add('orphan_parent_role', { uid, studentId: role.studentId ?? null });
      } else if (normalizeAdmissionNumber(role.admNo) !== normalizeAdmissionNumber(student.admNo)) {
        add('parent_role_admission_mismatch', { uid, studentId: role.studentId });
      }
    }
  }

  return {
    schoolCode: snapshot.schoolCode,
    summary: {
      studentsChecked: Object.keys(students).length,
      reservationsChecked: Object.keys(index).length,
      parentRolesChecked,
      issuesFound: issues.length,
    },
    limitations: [
      roles === null ? 'Parent roles not checked: Founder school exports do not include user_roles.' : 'Role metadata checked; Firebase Authentication emails were not verified.',
      'This audit only checks the supplied offline snapshot, not live Firebase data.',
    ],
    issues,
  };
}

function main(args) {
  if (args.length !== 1 && args.length !== 3) {
    throw new Error('Usage: node tools/audit-admission-index.cjs <Founder-school-export.json> [--roles <user_roles.json>]');
  }
  if (args.length === 3 && args[1] !== '--roles') {
    throw new Error('Optional parameter must be --roles <user_roles.json>.');
  }
  const snapshot = JSON.parse(fs.readFileSync(args[0], 'utf8'));
  const roles = args.length === 3 ? JSON.parse(fs.readFileSync(args[2], 'utf8')) : null;
  const report = auditSchoolExport(snapshot, roles);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  // A flagged export is not an execution failure; the report tells the operator
  // what needs review. Never auto-repair records or reservations.
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`Admission index audit failed: ${error.message}\n`); process.exitCode = 1; }
}

module.exports = { normalizeAdmissionNumber, auditSchoolExport };
