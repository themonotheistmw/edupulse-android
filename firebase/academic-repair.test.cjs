'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');

(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-edupulse',database:{host:'127.0.0.1',port:9000,rules:fs.readFileSync('database.rules.json','utf8')}});
 const base='schools_platform_v1/schools/A',session='2026-27',date='2026-12-10 Morning',missing='__MISSING__';
 const ctx=uid=>env.authenticatedContext(uid).database();
 try{
  await env.withSecurityRulesDisabled(c=>c.database().ref().set({
   founders:{owner:true},
   user_roles:{admin:{schoolId:'A',role:'admin'},teacher:{schoolId:'A',role:'teacher'},unassigned:{schoolId:'A',role:'teacher'},parent:{schoolId:'A',role:'parent',studentId:'s'},foreign:{schoolId:'B',role:'admin'}},
   schools_platform_v1:{schools:{A:{name:'Fixture',status:'Active',academicSession:session,teacherRosterEnabled:true,students:{s:{id:'s',name:'Pupil',className:'7th',status:'Active'}},classTeachers:{'7th':'teacher'},marks:{s:{'Term 1':{Math:50,English:70}}}},B:{status:'Active'}}}
  }));
  const admin=ctx('admin'),teacher=ctx('teacher'),foreign=ctx('foreign'),parent=ctx('parent'),unassigned=ctx('unassigned');
  const plan={ending:session,next:'2027-28',last:'8th',actorUid:'admin',reviewedAt:Date.now(),choices:{s:'Promote'}};
  await assertSucceeds(admin.ref(base+'/promotionPlan').set(plan));
  await assertFails(teacher.ref(base+'/promotionPlan').set({...plan,actorUid:'teacher'}));
  await assertFails(foreign.ref(base+'/promotionPlan').once('value'));
  await assertSucceeds(ctx('owner').ref(base+'/promotionPlan').once('value'));
  console.log('PASS: school-scoped promotion plan and Founder review');
  let seq=0;
  const makeId=()=>('receipt'+(++seq)).padEnd(20,'x');
  const att=(before,after)=>({kind:'attendance',session,target:date,term:'',className:'7th',edits:{s:{before,after}}});
  const marks=(before,after)=>({kind:'marks',session,target:'s',term:'Term 1',className:'7th',edits:{Math:{before,after}}});
  function patch(uid,role,id,r){
   const p={['academicReceipts/'+uid+'/'+id]:r,['auditLogs/'+id]:{actorUid:uid,role,action:r.kind==='attendance'?'SAVE_ATTENDANCE':'SAVE_MARKS',recordedAt:Date.now()}};
   for(const [key,edit] of Object.entries(r.edits)){
    if(r.kind==='attendance'){p['attendance/'+r.target+'/'+key]=edit.after;p['attendanceByStudent/'+key+'/'+r.target]=edit.after;}
    else p['marks/'+r.target+'/'+r.term+'/'+key]=edit.after===missing?null:edit.after;
   }
   return p;
  }
  const id=makeId(),r=att(missing,'P');
  await assertSucceeds(teacher.ref(base).update(patch('teacher','teacher',id,r)));
  assert.deepEqual((await teacher.ref(base+'/academicReceipts/teacher/'+id).once('value')).val(),r);
  assert.equal((await teacher.ref(base+'/attendance/'+date+'/s').once('value')).val(),'P');
  assert.equal((await parent.ref(base+'/attendanceByStudent/s/'+date).once('value')).val(),'P');
  await assertFails(teacher.ref(base).update(patch('teacher','teacher',id,r)));
  await assertFails(teacher.ref(base).update(patch('teacher','teacher',makeId(),att(missing,'A'))));
  const inconsistent=patch('teacher','teacher',makeId(),att('P','A'));inconsistent['attendanceByStudent/s/'+date]='L';
  await assertFails(teacher.ref(base).update(inconsistent));
  await assertFails(unassigned.ref(base).update(patch('unassigned','teacher',makeId(),att('P','A'))));
  await assertFails(foreign.ref(base+'/academicReceipts/teacher/'+id).once('value'));
  await assertFails(parent.ref(base+'/academicReceipts/teacher/'+id).once('value'));
  await assertSucceeds(teacher.ref(base).update(patch('teacher','teacher',makeId(),att('P','A'))));
  console.log('PASS: attendance conflict, assignment, mirrored write, immutable receipt and isolation');
  await assertSucceeds(teacher.ref(base).update(patch('teacher','teacher',makeId(),marks(50,60))));
  await assertFails(teacher.ref(base).update(patch('teacher','teacher',makeId(),marks(50,70))));
  await env.withSecurityRulesDisabled(c=>c.database().ref(base+'/marks/s/Term 1/_locked').set(true));
  await assertFails(teacher.ref(base).update(patch('teacher','teacher',makeId(),marks(60,65))));
  await assertSucceeds(admin.ref(base).update(patch('admin','admin',makeId(),marks(60,missing))));
  assert.equal((await admin.ref(base+'/marks/s/Term 1/Math').once('value')).val(),null);
  console.log('PASS: marks conflict, locked marks and deletion');
  // Use the same owner and record fields as the School app. Teacher writes
  // without postedByUid are correctly denied by the existing ownership rule.
  const diary=(id,academicSession,classwork)=>({id,academicSession,classwork,homework:'—',date:'2026-12-10',className:'7th',subject:'Math',postedBy:'Fixture teacher',postedByUid:'teacher'});
  await assertFails(teacher.ref(base+'/diaries/forged').set({...diary('forged',session,'Forged owner'),postedByUid:'admin'}));
  await assertSucceeds(teacher.ref(base+'/diaries/current').set(diary('current',session,'Test')));
  await assertFails(unassigned.ref(base+'/diaries/current').set({...diary('current',session,'Other teacher'),postedByUid:'unassigned'}));
  await env.withSecurityRulesDisabled(c=>c.database().ref(base+'/academicSession').set('2027-28'));
  await assertFails(teacher.ref(base).update(patch('teacher','teacher',makeId(),att('A','L'))));
  await assertFails(teacher.ref(base+'/diaries/stale').set(diary('stale',session,'Old year')));
  await assertSucceeds(teacher.ref(base+'/diaries/next').set(diary('next','2027-28','New year')));
  console.log('PASS: old-session writes rejected');
  console.log('ALL ACADEMIC RECEIPT AND PROMOTION RULE TESTS PASSED');
 }finally{await env.cleanup();}
})().catch(e=>{console.error(e);process.exitCode=1;});
