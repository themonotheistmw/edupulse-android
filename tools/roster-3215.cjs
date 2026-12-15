// Run from the corrected app checkout with node --test tools/roster-3215.cjs.
// Synthetic records only. Tests the update maps and service-side projection.
// Firebase permission enforcement is covered independently by firebase/fees.test.cjs.
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {teacherRoster}=require(process.cwd()+'/firebase/account-service/migration-preview.js');
const {prepareSessionClose}=require(process.cwd()+'/firebase/account-service/session-close.js');
const fields=['id','admNo','name','className','status','guardian','phone','routeId'];
function project(row){
  return Object.fromEntries(fields.filter(k=>row[k]!=null).map(k=>[k,row[k]]));
}
function client(file) {
  const html=fs.readFileSync(file,'utf8');
  const start=html.indexOf('const PROFILE_ROSTER_FIELDS =');
  const update=html.indexOf('function studentProfileUpdate(',start);
  const end=html.indexOf('\n    }',update);
  assert.ok(start>0 && update>start && end>update);
  const make=vm.runInNewContext(html.slice(start,end+6)+'\nstudentProfileUpdate',{},{filename:file});
  return (id,patch,enabled,fresh)=>structuredClone(make(id,patch,enabled,fresh));
}
const students=Object.fromEntries(Array.from({length:1500},(_,i)=>['k'+i,{
  id:'k'+i,admNo:String(i),name:'Fixture '+i,className:i%4===0?'8th':'7th',
  status:'Active',guardian:'Fixture',phone:'fixture',routeId:'bus'+(i%7),
  feeBalancePaise:i*109,totalPaidPaise:i,monthlyFee:13.4,feeStatus:'Pending',
  parentPasscode:'fake',notes:'fixture notes',lastFeeEntry:'p'+i,ledgerEntries:{},paymentMode:'sample'
}]));
for(const file of ['app/src/main/assets/index.html','founder/web/index.html']){
  const patch=client(file);
  test(file+' pairs all 1,500 profiles and excludes money, credentials and unlisted fields',()=>{
    for(const [key,profile] of Object.entries(students)){
      const created=patch(key,profile,true,true);
      assert.deepEqual(created,{['students/'+key]:profile,['teacherRoster/'+key]:project(profile)});
      assert.deepEqual(patch(key,profile,false,true),{['students/'+key]:profile});
    }
  });
  test(file+' pairs profile edits, transport removal and withdrawal without copying financial edits',()=>{
    const delta={name:'Changed',routeId:null,admNo:'revised',guardian:'Updated',phone:'fixture2',
      status:'Left',className:'8th',monthlyFeePaise:18000,leavingReason:'Withdrawn',feeBalancePaise:4505};
    const expected={};
    for(const [k,v] of Object.entries(delta)){
      expected['students/k1/'+k]=v;
      if(fields.includes(k))expected['teacherRoster/k1/'+k]=v;
    }
    assert.deepEqual(patch('k1',delta,true,false),expected);
    assert.deepEqual(patch('k1',{totalPaidPaise:95},true,false),{'students/k1/totalPaidPaise':95});
  });
}
test('session close keeps projection exact for all 1,500 promoted, graduated, retained and transferred profiles',()=>{
  const decisions=Object.fromEntries(Object.keys(students).map((key,i)=>[key,['Graduate','Promote','Retain','Transfer'][i%4]]));
  const before={students,teacherRosterEnabled:true,teacherRoster:teacherRoster(students),academicSession:'2026'};
  const after=prepareSessionClose(before,'2026','2027','8th',decisions,['7th','8th'],'fixture',1);
  assert.equal(Object.keys(after.teacherRoster).length,1500);
  assert.deepEqual(after.teacherRoster,teacherRoster(after.students));
  for(const [id,pupil] of Object.entries(after.students)){
    assert.deepEqual(after.teacherRoster[id],project(pupil));
    assert.equal(pupil.feeBalancePaise,students[id].feeBalancePaise);
    assert.equal(pupil.totalPaidPaise,students[id].totalPaidPaise);
    assert.equal(pupil.status,['Graduate','Transfer'].includes(decisions[id])?'Left':'Active');
    assert.equal(pupil.className,decisions[id]==='Promote'?'8th':students[id].className);
  }
  assert.deepEqual(after.archives['2026'].students,students);
});
