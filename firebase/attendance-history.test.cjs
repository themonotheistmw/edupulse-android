'use strict';

// Offline RTDB rule regression; use Firebase Emulator before production deployment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rules = JSON.parse(fs.readFileSync(path.join(__dirname,'database.rules.json'),'utf8')).rules;
const schoolRules = rules.schools_platform_v1.schools.$schoolId;
const data = {
  founders: { founder: true },
  user_roles: {
    teacherA: { role: 'teacher', schoolId: 'ABMT-01' }, teacherB: { role: 'teacher', schoolId: 'ABMT-01' },
    adminA: { role: 'admin', schoolId: 'ABMT-01' }, teacherOther: { role: 'teacher', schoolId: 'OTHER' },
    parentA: { role: 'parent', schoolId: 'ABMT-01', studentId: 'stuA' }
  },
  schools_platform_v1: { schools: { 'ABMT-01': {
    status: 'Active', students: { stuA: { className: '3rd' }, stuB: { className: '4th' } },
    classTeachers: { '3rd': 'teacherA', '4th': 'teacherB' }
  } } }
};

class Snap {
  constructor(v) { this.v = v; }
  child(p) { return new Snap(String(p).split('/').reduce((v, k) => v && typeof v === 'object' ? v[k] : undefined, this.v)); }
  val() { return this.v === undefined ? null : this.v; }
  exists() { return this.v !== undefined && this.v !== null; }
  isString() { return typeof this.v === 'string'; }
}

function check(expr, { uid='teacherA', studentId='stuA', before='P', after='A' } = {}) {
  return Boolean(vm.runInNewContext(expr, {
    auth:uid ? {uid} : null, root:new Snap(data), data:new Snap(before), newData:new Snap(after),
    $schoolId:'ABMT-01',$studentId:studentId,$date:'2026-11-30 Morning',$registerKey:'2026-11-30 Morning'
  }));
}

test('teachers cannot overwrite or delete an entire student attendance history', () => {
  const whole=schoolRules.attendanceByStudent.$studentId['.write'];
  assert.equal(check(whole, { uid:'teacherA', after:{'2026-11-29 Morning':'A'} }),false);
  assert.equal(check(whole, { uid:'teacherA', after:null }),false);
  assert.equal(check(whole, { uid:'adminA', after:{'2026-11-29 Morning':'A'} }),true);
  assert.equal(check(rules.schools_platform_v1.schools['.write'], { uid:'founder' }),true);
});

for (const [label,write] of [
  ['attendanceByStudent leaf',schoolRules.attendanceByStudent.$studentId.$registerKey['.write']],
  ['daily attendance leaf',schoolRules.attendance.$date.$studentId['.write']]
]) {
  test(`${label}: assigned teacher may mark P/A/L but cannot delete or forge values`,()=>{
    for(const status of ['P','A','L'])assert.equal(check(write,{after:status}),true);
    for(const status of [null,'','X',0,{'2026-11-30 Morning':'P'}])assert.equal(check(write,{after:status}),false);
    assert.equal(check(write,{studentId:'stuB'}),false);
    assert.equal(check(write,{uid:'teacherB'}),false);
    assert.equal(check(write,{uid:'teacherOther'}),false);
    assert.equal(check(write,{uid:'parentA'}),false);
    assert.equal(check(write,{uid:null}),false);
    data.schools_platform_v1.schools['ABMT-01'].status='Paused';
    assert.equal(check(write),false);
    data.schools_platform_v1.schools['ABMT-01'].status='Active';
  });
}

test('School attendance saves both mirrored statuses at leaf paths',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','app/src/main/assets/index.html'),'utf8');
  assert.match(html,/multiPatch\[`attendance\/\$\{registerKey\}\/\$\{s\._key\}`\] = v/);
  assert.match(html,/multiPatch\[`attendanceByStudent\/\$\{s\._key\}\/\$\{registerKey\}`\] = v/);
  assert.match(html,/await update\(ref\(db, `schools_platform_v1\/schools\/\$\{state\.schoolId\}`\), multiPatch\)/);
});
