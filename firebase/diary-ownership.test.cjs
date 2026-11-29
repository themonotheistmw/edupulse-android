'use strict';

// Offline Firebase rule regression checks; confirm with Emulator before deploying.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'database.rules.json'), 'utf8')).rules;
const diaryRules = rules.schools_platform_v1.schools.$schoolId.diaries.$diaryId;
const database = {
  founders: { founder: true },
  user_roles: {
    teacher1: { schoolId: 'ABMT-01', role: 'teacher' },
    teacher2: { schoolId: 'ABMT-01', role: 'teacher' },
    teacherForeign: { schoolId: 'OTHER', role: 'teacher' },
    principal: { schoolId: 'ABMT-01', role: 'admin' },
    parent1: { schoolId: 'ABMT-01', role: 'parent' }
  },
  schools_platform_v1: { schools: { 'ABMT-01': { status: 'Active' } } }
};

class Snap {
  constructor(value) { this.value = value; }
  val() { return this.value === undefined ? null : this.value; }
  exists() { return this.value !== undefined && this.value !== null; }
  isString() { return typeof this.value === 'string'; }
  child(path) {
    return new Snap(String(path).split('/').reduce((value, segment) => value && typeof value === 'object' ? value[segment] : undefined, this.value));
  }
  hasChildren(fields) { return fields.every((field) => this.child(field).exists()); }
}

const record = {
  id: 'd_1', date: '2026-11-30', className: '3rd', subject: 'English',
  classwork: 'Chapter one', homework: 'Exercise one', postedBy: 'Teacher One', postedByUid: 'teacher1'
};

function allowed({ uid = 'teacher1', before = null, after = record, diaryId = 'd_1' } = {}) {
  return Boolean(vm.runInNewContext(diaryRules['.write'], {
    auth: uid ? { uid } : null, root: new Snap(database), data: new Snap(before), newData: new Snap(after),
    $schoolId: 'ABMT-01', $diaryId: diaryId
  }));
}

test('teachers can post only entries carrying their own immutable UID', () => {
  assert.equal(allowed(), true);
  assert.equal(allowed({ after: { ...record, postedByUid: 'teacher2' } }), false);
  assert.equal(allowed({ after: { ...record, postedByUid: undefined } }), false);
  assert.equal(allowed({ diaryId: 'd_2' }), false);
  assert.equal(allowed({ after: { ...record, subject: 10 } }), false);
  assert.equal(allowed({ uid: 'teacherForeign' }), false);
  assert.equal(allowed({ uid: 'parent1' }), false);
  assert.equal(allowed({ uid: null }), false);
});

test('teachers cannot overwrite existing diary entries, even their own', () => {
  assert.equal(allowed({ before: record, after: { ...record, homework: 'Changed silently' } }), false);
  assert.equal(allowed({ uid: 'teacher2', before: record, after: record }), false);
});

test('teachers may delete their own new entries, but not other teachers or legacy entries', () => {
  assert.equal(allowed({ before: record, after: null }), true);
  assert.equal(allowed({ uid: 'teacher2', before: record, after: null }), false);
  const legacy = { ...record };
  delete legacy.postedByUid;
  assert.equal(allowed({ before: legacy, after: null }), false);
  assert.equal(allowed({ uid: 'principal', before: legacy, after: null }), true);
  assert.equal(allowed({ uid: 'founder', before: legacy, after: null }), true);
});

test('Principal/Founder retain corrections; paused schools disallow changes', () => {
  assert.equal(allowed({ uid: 'principal', before: record, after: { ...record, homework: 'Corrected' } }), true);
  assert.equal(allowed({ uid: 'founder', before: record, after: null }), true);
  database.schools_platform_v1.schools['ABMT-01'].status = 'Paused';
  assert.equal(allowed(), false);
  assert.equal(allowed({ uid: 'principal' }), false);
  database.schools_platform_v1.schools['ABMT-01'].status = 'Active';
});

test('School diary UI uses authenticated UID for ownership, without restricting class selection', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/index.html'), 'utf8');
  assert.match(html, /const canDel = state\.role === 'admin' \|\| \(state\.role === 'teacher' && d\.postedByUid === state\.user\.uid\)/);
  assert.match(html, /postedBy: state\.displayName \|\| state\.role, postedByUid: state\.user\.uid/);
  assert.match(html, /<select id="dCls"/);
  assert.match(html, /<select id="dSub"/);
});
