'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { sessionFingerprintInput } = require('../founder/web/session-close.js');
const { verifySessionBackup } = require('./verify-session-backup.cjs');

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'edupulse-backup-test-'));
  const file = path.join(directory, 'session-close.json');
  const school = { academicSession: '2026-27', students: { a: { className: '3rd', name: 'Pupil', feeBalance: 100 } } };
  const hash = createHash('sha256').update(sessionFingerprintInput(school)).digest('hex');
  const backup = { formatVersion: 1, schoolCode: 'ABMT-01', school,
    plan: { ending: '2026-27', next: '2027-28', choices: { a: 'Promote' }, hash } };
  fs.writeFileSync(file, JSON.stringify(backup), { mode: 0o600 });
  return { directory, file, school, backup, hash, cleanup: () => fs.rmSync(directory, { recursive: true, force: true }) };
}

test('Private Founder snapshot is verified without reading or writing Firebase', () => {
  const f = fixture();
  try {
    const report = verifySessionBackup(f.file, 'ABMT-01', f.hash);
    assert.equal(report.schoolCode, 'ABMT-01');
    assert.equal(report.ending, '2026-27');
    assert.equal(report.hash, f.hash);
  } finally { f.cleanup(); }
});

test('Backup verifier rejects tampered balances or stale plan fingerprints', () => {
  const f = fixture();
  try {
    f.backup.school.students.a.feeBalance = 0;
    fs.writeFileSync(f.file, JSON.stringify(f.backup));
    assert.throws(() => verifySessionBackup(f.file, 'ABMT-01', f.hash), /fingerprint does not match/);
  } finally { f.cleanup(); }
});

test('Backup verifier rejects wrong school, incomplete snapshot and exposed permissions', () => {
  const f = fixture();
  try {
    assert.throws(() => verifySessionBackup(f.file, 'OTHER', f.hash), /school code does not match/);
    fs.chmodSync(f.file, 0o644);
    assert.throws(() => verifySessionBackup(f.file, 'ABMT-01', f.hash), /private regular file/);
    fs.chmodSync(f.file, 0o600);
    fs.writeFileSync(f.file, JSON.stringify({ formatVersion: 1, schoolCode: 'ABMT-01' }));
    assert.throws(() => verifySessionBackup(f.file), /Incomplete year-end backup/);
  } finally { f.cleanup(); }
});
