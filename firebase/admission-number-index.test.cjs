'use strict';

// Offline regression checks. Run Firebase Emulator rules tests before live deployment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'database.rules.json'), 'utf8')).rules;
const schoolRules = rules.schools_platform_v1.schools.$schoolId;
const rootData = {
  founders: { founderA: true },
  user_roles: {
    adminA: { role: 'admin', schoolId: 'SCH-01' },
    adminB: { role: 'admin', schoolId: 'SCH-02' },
    teacherA: { role: 'teacher', schoolId: 'SCH-01' },
    parentA: { role: 'parent', schoolId: 'SCH-01', studentId: 'stu1' }
  },
  schools_platform_v1: { schools: { 'SCH-01': {
    status: 'Active', admissionNumberIndex: { a001: 'stu1' }
  } } }
};

class Snap {
  constructor(value, ancestor = null) { this.value = value; this.ancestor = ancestor; }
  child(key) {
    const value = String(key).split('/').reduce((obj, part) => obj != null && typeof obj === 'object' ? obj[part] : undefined, this.value);
    return new Snap(value, this);
  }
  parent() { return this.ancestor; }
  val() { return this.value === undefined ? null : this.value; }
  exists() { return this.value !== undefined && this.value !== null; }
  isString() { return typeof this.value === 'string'; }
}

function evaluate(expression, { uid = 'adminA', old = null, next = 'stu1', studentId = 'stu1', number = 'A-001', numberKey = 'a001', field = 'admNo' } = {}) {
  const parent = new Snap({ admNo: number, admNoKey: numberKey });
  const newData = field ? parent.child(field) : new Snap(next);
  const data = new Snap(old);
  return Boolean(vm.runInNewContext(expression, {
    auth: uid ? { uid } : null,
    root: new Snap(rootData),
    data,
    newData,
    $schoolId: 'SCH-01',
    $studentId: studentId,
    $numberKey: numberKey
  }));
}

function admissionFunctions(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const match = html.match(/    function admissionIndexKey\(number\) \{[\s\S]*?\n    \}\n\n    async function reserveAdmissionNumber\([\s\S]*?\n    \}\n\n    async function releaseOldAdmissionNumber\([\s\S]*?\n    \}/);
  assert.ok(match, `Admission reservation helpers exist in ${htmlPath}`);
  const store = new Map();
  const db = {};
  const ref = (_, refPath) => ({
    async transaction(updateFn) {
      const current = store.has(refPath) ? store.get(refPath) : null;
      const proposed = updateFn(current);
      if (proposed === undefined) return { committed: false };
      if (proposed === null) store.delete(refPath);
      else store.set(refPath, proposed);
      return { committed: true };
    }
  });
  const context = vm.createContext({ db, ref });
  const helpers = vm.runInContext(`${match[0]}\n({ admissionIndexKey, reserveAdmissionNumber, releaseOldAdmissionNumber })`, context);
  return { ...helpers, store, html };
}

test('admission-number index is writable and readable only by school admins or Founder', () => {
  const index = schoolRules.admissionNumberIndex;
  for (const uid of ['adminA', 'founderA']) {
    assert.equal(evaluate(index['.read'], { uid }), true);
    assert.equal(evaluate(index.$numberKey['.write'], { uid, field: null }), true);
  }
  for (const uid of ['teacherA', 'parentA', 'adminB', null]) {
    assert.equal(evaluate(index['.read'], { uid }), false);
    assert.equal(evaluate(index.$numberKey['.write'], { uid, field: null }), false);
  }
  rootData.schools_platform_v1.schools['SCH-01'].status = 'Paused';
  assert.equal(evaluate(index.$numberKey['.write'], { field: null }), false);
  rootData.schools_platform_v1.schools['SCH-01'].status = 'Active';
  assert.equal(evaluate(index.$numberKey['.validate'], { field: null, next: 'stu1' }), true);
  assert.equal(evaluate(index.$numberKey['.validate'], { field: null, next: '' }), false);
});

test('existing reservations cannot be reassigned to a different student', () => {
  const write = schoolRules.admissionNumberIndex.$numberKey['.write'];
  assert.equal(evaluate(write, { old: 'stu1', next: 'stu1', field: null }), true);
  assert.equal(evaluate(write, { old: 'stu1', next: 'stu2', field: null }), false);
  assert.equal(evaluate(write, { old: 'stu1', next: null, field: null }), true);
});

test('student admission number requires a reservation pointing to that immutable student ID', () => {
  const fields = schoolRules.students.$studentId;
  assert.equal(evaluate(fields.admNo['.validate']), true);
  assert.equal(evaluate(fields.admNoKey['.validate'], { field: 'admNoKey' }), true);
  assert.equal(evaluate(fields.admNo['.validate'], { studentId: 'stu2' }), false);
  assert.equal(evaluate(fields.admNoKey['.validate'], { field: 'admNoKey', studentId: 'stu2' }), false);
  assert.equal(evaluate(fields.admNo['.validate'], { number: '', numberKey: '' }), true);
  assert.equal(evaluate(fields.admNo['.validate'], { number: 'A-001', numberKey: '' }), false);
});

for (const file of ['app/src/main/assets/index.html', 'founder/web/index.html']) {
  test(`${file}: normalized reservation rejects collisions and releases only owned old numbers`, async () => {
    const helpers = admissionFunctions(path.join(__dirname, '..', file));
    assert.equal(helpers.admissionIndexKey(' A-001 '), 'a001');
    assert.equal(helpers.admissionIndexKey('a 001'), 'a001', 'Match parent-login email slug');
    assert.equal(helpers.admissionIndexKey('0007'), '0007', 'Preserve leading zeros');
    const newKey = await helpers.reserveAdmissionNumber('SCH-01', ' A-001 ', 'stu1');
    assert.equal(newKey, 'a001');
    await assert.rejects(helpers.reserveAdmissionNumber('SCH-01', 'a 001', 'stu2'), /reserved for another student/);
    await helpers.releaseOldAdmissionNumber('SCH-01', 'A001', 'stu2', '');
    assert.equal(helpers.store.size, 1, 'Unrelated student cannot release the reservation');
    await helpers.reserveAdmissionNumber('SCH-01', 'B002', 'stu1');
    await helpers.releaseOldAdmissionNumber('SCH-01', 'A001', 'stu1', 'b002');
    assert.equal(helpers.store.size, 1);
    assert.match([...helpers.store.keys()][0], /\/b002$/);
    await assert.rejects(helpers.reserveAdmissionNumber('SCH-01', '---', 'stu3'), /letters or digits/);
  });
}

test('school admissions never generate an unreserved number and both editors reserve first', () => {
  const school = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/index.html'), 'utf8');
  const founder = fs.readFileSync(path.join(__dirname, '..', 'founder/web/index.html'), 'utf8');
  assert.match(school, /id: stuId, admNo: '', admNoKey: ''/);
  assert.match(school, /const reservedKey = await reserveAdmissionNumber\(state\.schoolId, admNo, key\);/);
  assert.match(founder, /const reservedKey = await reserveAdmissionNumber\(code, admNo, key\);/);
  assert.match(school, /await releaseOldAdmissionNumber\(state\.schoolId, prev\.admNo, key, reservedKey\)/);
  assert.match(founder, /await releaseOldAdmissionNumber\(code, existing\.admNo, key, reservedKey\)/);
});

test('manual and bulk parent logins reject ambiguous admission IDs and link by student key', () => {
  const founder = fs.readFileSync(path.join(__dirname, '..', 'founder/web/index.html'), 'utf8');
  assert.match(founder, /const matches = toArray\(sc\?\.students\)\.filter/);
  assert.match(founder, /if \(matches\.length !== 1\)/);
  assert.match(founder, /linkedStudentId = matches\[0\]\._key/);
  assert.match(founder, /payload\.studentId = linkedStudentId/);
  assert.match(founder, /const numberCounts = new Map\(\)/);
  assert.match(founder, /numberCounts\.get\(admissionIndexKey\(s\.admNo\)\) === 1/);
  assert.match(founder, /await reserveAdmissionNumber\(schoolId, String\(s\.admNo\)\.trim\(\), s\._key\)/);
  assert.match(founder, /studentId:s\._key/);
});
