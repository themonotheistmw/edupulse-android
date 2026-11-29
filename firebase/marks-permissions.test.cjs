'use strict';

// Offline regression checks; Firebase Emulator permission tests are required
// before deploying database.rules.json to a live project.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'database.rules.json'), 'utf8')).rules;
const schoolRules = rules.schools_platform_v1.schools.$schoolId;
const termRules = schoolRules.marks.$studentId.$term;

class Snap {
  constructor(value, parent=null) { this.value=value;this.parentSnap=parent; }
  child(p) {
    const value=String(p).split('/').reduce((obj,key)=>obj != null && typeof obj==='object' ? obj[key] : undefined,this.value);
    return new Snap(value,this);
  }
  parent() { return this.parentSnap; }
  val() { return this.value==null ? null : this.value; }
  exists() { return this.value!=null; }
}

const db={
  schools_platform_v1:{schools:{'ABMT-01':{
    status:'Active', students:{a:{className:'3rd'},b:{className:'4th'}},
    markAssignments:{'3rd':{Math:'teacherA'}}
  }}},
  user_roles:{teacherA:{role:'teacher',schoolId:'ABMT-01'},teacherB:{role:'teacher',schoolId:'ABMT-01'},
    teacherOther:{role:'teacher',schoolId:'ALAMDAR-03'},adminA:{role:'admin',schoolId:'ABMT-01'}},
  founders:{founderA:true}
};

function evaluate(expression,{uid='teacherA',studentId='a',field='Math',locked=false,before=8,after=9}={}) {
  const fieldName={toString:()=>field,matches:(re)=>re.test(field)};
  const parent=new Snap({_locked:locked});
  return Boolean(vm.runInNewContext(expression,{
    auth:{uid},root:new Snap(db),data:new Snap(before,parent),newData:new Snap(after,parent),
    $schoolId:'ABMT-01',$studentId:studentId,$term:'F1',$field:fieldName
  }));
}

test('only Founder and admin have whole-term and publication control',()=>{
  assert.equal(evaluate(termRules['.write'],{uid:'teacherA'}),false);
  assert.equal(evaluate(termRules['.write'],{uid:'adminA'}),true);
  assert.equal(evaluate(termRules['.write'],{uid:'founderA'}),true);
  assert.equal(termRules._locked['.write'],undefined,'Teacher must not receive a separate lock grant');
});

test('teachers can enter assigned class/subject marks only while unlocked',()=>{
  const rule=termRules.$field['.write'];
  assert.equal(evaluate(rule),true);
  assert.equal(evaluate(rule,{field:'English'}),false);
  assert.equal(evaluate(rule,{studentId:'b'}),false);
  assert.equal(evaluate(rule,{uid:'teacherB'}),false);
  assert.equal(evaluate(rule,{uid:'teacherOther'}),false);
  assert.equal(evaluate(rule,{locked:true}),false);
  assert.equal(evaluate(rule,{after:null}),false,'Teacher may not erase published or unentered marks');
  assert.equal(evaluate(rule,{field:'_locked'}),false);
  db.schools_platform_v1.schools['ABMT-01'].status='Paused';
  assert.equal(evaluate(rule),false);
  db.schools_platform_v1.schools['ABMT-01'].status='Active';
});

test('teachers cannot assign themselves marks permissions',()=>{
  const assignment=schoolRules.markAssignments;
  assert.equal(evaluate(assignment['.write'],{uid:'teacherA'}),false);
  assert.equal(evaluate(assignment['.write'],{uid:'adminA'}),true);
  assert.equal(evaluate(assignment['.write'],{uid:'founderA'}),true);
  assert.match(assignment.$class.$subject['.validate'],/role'\)\.val\(\) === 'teacher'/);
});

test('School marks editor restricts subjects and uses leaf writes for teachers',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','app','src','main','assets','index.html'),'utf8');
  assert.match(html,/markAssignments\?\.\[activeStu\?\.className\]\?\.\[sub\] === state\.user\?\.uid/);
  assert.match(html,/if \(!canEditSubject\(sub\)\) return;/);
  assert.match(html,/for \(const \[sub, value\] of Object\.entries\(changes\)\) await set\(ref\(db, `\$\{termPath\}\/\$\{sub\}`\), value\)/);
  assert.match(html,/Only the Principal or Founder may clear entered marks/);
  assert.match(html,/btnSaveMarkAssignment/);
});
