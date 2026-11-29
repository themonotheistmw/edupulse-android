'use strict';

// Offline Firebase RTDB checks. Device-supplied GPS cannot be verified by these rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rules = JSON.parse(fs.readFileSync(path.join(__dirname,'database.rules.json'),'utf8')).rules;
const checkin = rules.schools_platform_v1.schools.$schoolId.staffCheckins.$checkinId;
const now = 1796000000000;
const db = {
  founders:{ founder:true },
  user_roles:{ teacher1:{role:'teacher',schoolId:'ABMT-01'}, teacher2:{role:'teacher',schoolId:'ABMT-01'},
    teacherOther:{role:'teacher',schoolId:'OTHER'}, principal:{role:'admin',schoolId:'ABMT-01'}, parent:{role:'parent',schoolId:'ABMT-01'} },
  schools_platform_v1:{ schools:{'ABMT-01':{status:'Active'}} }
};

class Snap {
  constructor(value) { this.value=value; }
  child(p) { return new Snap(String(p).split('/').reduce((v,k)=>v && typeof v==='object'?v[k]:undefined,this.value)); }
  val() { return this.value===undefined?null:this.value; }
  exists() { return this.value!==undefined && this.value!==null; }
  isString() { return typeof this.value==='string'; }
  isNumber() { return typeof this.value==='number'; }
  hasChildren(keys) { return keys.every(k=>this.child(k).exists()); }
}

const valid = { id:'sc_2026-11-30_teacher1',uid:'teacher1',teacher:'Teacher One',date:'2026-11-30',
  time:'09:00 IST',location:'GPS 34.10000, 74.80000 (±10m)',accuracyMeters:10,recordedAt:now-1000 };

function check(expr,{uid='teacher1',old=null,next=valid}={}) {
  const context=vm.createContext({auth:uid?{uid}:null,root:new Snap(db),data:new Snap(old),newData:new Snap(next),
    $schoolId:'ABMT-01',$checkinId:'sc_2026-11-30_teacher1',now});
  vm.runInContext('String.prototype.matches = function(re) { return re.test(this.toString()); }',context);
  return Boolean(vm.runInContext(expr,context));
}

function accepted(args){return check(checkin['.write'],args) && check(checkin['.validate'],args);}

test('new staff check-ins need a fresh server-backed timestamp',()=>{
  assert.equal(accepted(),true);
  assert.equal(accepted({next:{...valid,recordedAt:now-300000}}),true);
  assert.equal(accepted({next:{...valid,recordedAt:now-300001}}),false);
  assert.equal(accepted({next:{...valid,recordedAt:now+1}}),false);
  assert.equal(accepted({next:{...valid,recordedAt:'now'}}),false);
  const legacy={...valid}; delete legacy.recordedAt;
  assert.equal(accepted({next:legacy}),false);
});

test('the same teacher may refresh their own check-in, never rewrite another teacher',()=>{
  assert.equal(accepted({old:{...valid,recordedAt:now-2000},next:valid}),true);
  assert.equal(accepted({old:{...valid,recordedAt:now-1000},next:{...valid,recordedAt:now-2000}}),false);
  const legacy={...valid};delete legacy.recordedAt;
  assert.equal(accepted({old:legacy,next:valid}),true,'Previous entries can gain verified timestamps on update');
  assert.equal(accepted({old:{...valid,uid:'teacher2'}}),false);
  assert.equal(accepted({old:valid,next:{...valid,date:'2026-12-01'}}),false);
  assert.equal(accepted({uid:'teacher2',next:{...valid,uid:'teacher2'}}),false);
});

test('wrong school, parent, or paused-school check-in remains forbidden',()=>{
  for(const uid of ['teacherOther','parent',null])assert.equal(check(checkin['.write'],{uid}),false);
  assert.equal(check(checkin['.write'],{next:null}),false);
  db.schools_platform_v1.schools['ABMT-01'].status='Paused';
  assert.equal(check(checkin['.write']),false);
  db.schools_platform_v1.schools['ABMT-01'].status='Active';
});

test('School check-in writes server timestamp and displays server time where available',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','app/src/main/assets/index.html'),'utf8');
  assert.match(html,/accuracyMeters: acc, recordedAt: serverTimestamp\(\)/);
  assert.match(html,/checkinDisplayDate\(c\) === todayIST\(\)/);
  assert.match(html,/checkinDisplayTime\(myCheckin\)/);
  assert.match(html,/Device GPS coordinates are requested to punch in/);
  const helperSource=html.match(/    function checkinDisplayDate\(record\) \{[\s\S]*?\n    \}\n\n    function checkinDisplayTime\(record\) \{[\s\S]*?\n    \}/);
  assert.ok(helperSource);
  const helpers=vm.runInNewContext(helperSource[0]+'\n({checkinDisplayDate,checkinDisplayTime})');
  assert.equal(helpers.checkinDisplayDate({date:'fake',recordedAt:now}),new Date(now).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}));
  assert.equal(helpers.checkinDisplayDate({date:'legacy'}),'legacy');
  assert.equal(helpers.checkinDisplayTime({time:'legacy'}),'legacy');
  assert.notEqual(helpers.checkinDisplayTime({time:'fake',recordedAt:now}),'fake');
});
