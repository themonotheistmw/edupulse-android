'use strict';

// Offline regression checks. These assert structure and naming, not full
// Firebase rule evaluation; run Emulator tests before any live deployment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { expectedRole } = require('./staff-login-identity.cjs');

test('legacy and named administrator addresses recover only in their school', () => {
  assert.equal(expectedRole('admin.abmt01@edupulse.app', 'ABMT-01'), 'admin');
  assert.equal(expectedRole('admin.abmt01.mehraj@edupulse.app', 'ABMT-01'), 'admin');
  assert.equal(expectedRole('ADMIN.ABMT01.MEHRAJ@EDUPULSE.APP', 'ABMT-01'), 'admin');
  assert.equal(expectedRole('admin.alamdar03.mehraj@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('admin.abmt01.mehraj.extra@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('admin.abmt01.mehraj@other.example', 'ABMT-01'), null);
});

test('teacher and accountant recovery reject parents and wrong schools', () => {
  assert.equal(expectedRole('teacher.abmt01.mehraj@edupulse.app', 'ABMT-01'), 'teacher');
  assert.equal(expectedRole('accountant.abmt01.mehraj@edupulse.app', 'ABMT-01'), 'accountant');
  assert.equal(expectedRole('parent.abmt01.366@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('teacher.alamdar03.mehraj@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('teacher.abmt01@edupulse.app', 'ABMT-01'), null);
});

test('audit entry schema binds author and claimed role to authentication', () => {
  const json = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase', 'database.rules.json'), 'utf8'));
  assert.equal(json.rules['.read'], false);
  assert.equal(json.rules['.write'], false);
  const audit = json.rules.schools_platform_v1.schools.$schoolId.auditLogs.$logId;
  assert.match(audit['.write'], /!data\.exists\(\)/);
  assert.match(audit['.write'], /newData\.exists\(\)/);
  assert.match(audit['.validate'], /child\('actorUid'\)\.val\(\) === auth\.uid/);
  assert.match(audit['.validate'], /child\('role'\)\.val\(\)/);
  assert.match(audit['.validate'], /child\('recordedAt'\)\.isNumber\(\)/);
});

test('staff check-in rules enforce ownership but preserve same-user updates', () => {
  const json = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase', 'database.rules.json'), 'utf8'));
  const checkin = json.rules.schools_platform_v1.schools.$schoolId.staffCheckins.$checkinId;
  assert.match(checkin['.write'], /data\.child\('uid'\)\.val\(\) === auth\.uid/);
  assert.match(checkin['.write'], /!data\.exists\(\) \|\|/);
  assert.match(checkin['.validate'], /child\('uid'\)\.val\(\) === auth\.uid/);
  assert.match(checkin['.validate'], /\$checkinId === 'sc_'/);
  assert.match(checkin['.validate'], /child\('date'\)\.isString\(\)/);
});

test('Founder login issuance preflights role authorization', () => {
  const founder = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
  assert.match(founder, /Founder verification failed\. No Authentication account was created/);
  assert.match(founder, /auth\.currentUser\?\.uid !== issuingUid/);
  assert.match(founder, /Enter a numeric PIN containing 6/);
});
