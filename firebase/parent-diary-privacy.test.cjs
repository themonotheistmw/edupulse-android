'use strict';

// Offline Firebase RTDB rules and subscription checks. Use Emulator before deployment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'database.rules.json'), 'utf8')).rules;
const diaries = rules.schools_platform_v1.schools.$schoolId.diaries;
const rootData = {
  founders: { founder: true },
  user_roles: {
    parentA: { role: 'parent', schoolId: 'ABMT-01', studentId: 'stuA' },
    parentB: { role: 'parent', schoolId: 'ABMT-01', studentId: 'stuB' },
    parentOther: { role: 'parent', schoolId: 'OTHER', studentId: 'stuC' },
    teacherA: { role: 'teacher', schoolId: 'ABMT-01' },
    principal: { role: 'admin', schoolId: 'ABMT-01' },
    accountant: { role: 'accountant', schoolId: 'ABMT-01' }
  },
  schools_platform_v1: { schools: { 'ABMT-01': {
    status: 'Active', students: { stuA: { className: '3rd' }, stuB: { className: '4th' } }
  } } }
};

class Snap {
  constructor(value) { this.value = value; }
  child(p) { return new Snap(String(p).split('/').reduce((v,k)=>v && typeof v === 'object' ? v[k] : undefined,this.value)); }
  val() { return this.value === undefined ? null : this.value; }
  isString() { return typeof this.value === 'string'; }
}

function canRead({ uid='parentA', orderByChild='className', equalTo='3rd' } = {}) {
  return Boolean(vm.runInNewContext(diaries['.read'], {
    auth: uid ? { uid } : null,
    root: new Snap(rootData),
    query: { orderByChild, equalTo },
    $schoolId: 'ABMT-01'
  }));
}

test('parent sees diaries only when query matches their own student class', () => {
  assert.equal(canRead(),true);
  assert.equal(canRead({ uid:'parentB', equalTo:'4th' }),true);
  assert.equal(canRead({ equalTo:'4th' }),false);
  assert.equal(canRead({ orderByChild:'date', equalTo:'3rd' }),false);
  assert.equal(canRead({ orderByChild:null, equalTo:null }),false);
  assert.equal(canRead({ equalTo:null }),false);
  assert.equal(canRead({ uid:'parentOther' }),false);
  assert.equal(canRead({ uid:null }),false);
});

test('school staff and Founder retain all-class diary reads',()=>{
  for (const uid of ['teacherA','principal','accountant','founder']) {
    assert.equal(canRead({ uid, orderByChild:null, equalTo:null }),true,uid);
  }
  rootData.schools_platform_v1.schools['ABMT-01'].status='Paused';
  assert.equal(canRead(),false);
  assert.equal(canRead({ uid:'teacherA' }),false);
  rootData.schools_platform_v1.schools['ABMT-01'].status='Active';
});

test('diary collection has an index for efficient class-specific queries',()=>{
  assert.equal(diaries['.indexOn'],'className');
});

test('parent diary subscription switches with the student class and cancels old listener',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','app/src/main/assets/index.html'),'utf8');
  assert.match(html,/if \(state\.role !== 'parent'\) bind\('diaries', 'diaries'\)/);
  assert.match(html,/let className, stopOpenSlots, stopDiary/);
  assert.match(html,/stopOpenSlots\?\.\(\); stopDiary\?\.\(\);/);
  assert.match(html,/if \(className !== pupil\?\.className\) \{\s*stopOpenSlots\?\.\(\);\s*stopDiary\?\.\(\);/);
  assert.match(html,/state\.school\.diaries = \{\};\s*const selectedClass = className/);
  assert.match(html,/stopDiary = listenDirect\(ref\(db, `\$\{base\}\/diaries`\)\.orderByChild\('className'\)\.equalTo\(selectedClass\), 'parent class diary'/);
  assert.match(html,/if \(className !== selectedClass\) return;\s*state\.school\.diaries = snap\.val\(\) \|\| \{\}/);
  assert.match(html,/const allForClass = toArr\(state\.school\.diaries\)\.filter\(\(d\) => d\.className === stu\.className\)/);
});
