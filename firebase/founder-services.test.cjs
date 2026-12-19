'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {migrateSchool,fingerprint}=require('./account-service/school-migration.cjs');
const {closeSchoolSession}=require('./account-service/founder-session.cjs');
const {deleteSchoolAdmin,recoverSchoolAdminDeletion}=require('./account-service/founder-admin-deletion.cjs');
const {syncTeacherRoster}=require('./account-service/teacher-roster.cjs');
function fixture(){
 const now=Date.now();
 let state={founders:{owner:true},user_roles:{old:{schoolId:'A',role:'admin'},replacement:{schoolId:'A',role:'admin'},teacher:{schoolId:'A',role:'teacher'}},
 schools_platform_v1:{schools:{A:{status:'Active',academicSession:'2026',students:{s:{name:'Fixture',className:'7th',feeBalance:12.34,totalPaid:5,monthlyFee:10,transportFee:0}}}}},
 admin_deletion_requests:{request1:{founderUid:'owner',targetUid:'old',schoolId:'A',targetEmail:'admin.a@edupulse.app',status:'pending',createdAt:now}}};
 let seq=0,caller={uid:'owner',auth_time:Math.floor(now/1000)},deleted=0;
 const get=(p)=>p.split('/').filter(Boolean).reduce((x,k)=>x?.[k],state)??null;
 function set(p,value){const a=p.split('/').filter(Boolean);if(!a.length){state=value;return;}let o=state;for(const k of a.slice(0,-1)){if(!o[k])o[k]={};o=o[k];}if(value===null)delete o[a.at(-1)];else o[a.at(-1)]=structuredClone(value);}
 function ref(p=''){return {child:k=>ref([p,k].filter(Boolean).join('/')),get:async()=>({val:()=>structuredClone(get(p))}),once:async()=>({val:()=>structuredClone(get(p))}),
 set:async v=>set(p,v),update:async patch=>{for(const [k,v] of Object.entries(patch))set([p,k].filter(Boolean).join('/'),v);},push:()=>({key:'audit'+(++seq)}),on(){},off(){},
 transaction:async fn=>{const v=fn(structuredClone(get(p)));if(v===undefined)return{committed:false};set(p,v);return{committed:true,snapshot:{val:()=>structuredClone(v)}}}};}
 const auth={verifyIdToken:async()=>caller,getUser:async()=>({email:'admin.a@edupulse.app'}),updateUser:async()=>{},deleteUser:async()=>{deleted++;}};
 return{auth,db:{ref},get,set,clock:()=>now,setCaller:c=>caller=c,deleted:()=>deleted,school:'schools_platform_v1/schools/A'};
}
test('money migration is atomic, exact and rejects stale preview or unauthorized actor',async()=>{
 const x=fixture(),hash=fingerprint(x.get(x.school));
 await assert.rejects(migrateSchool({...x,token:'fixture',body:{schoolId:'A',hash:'0'.repeat(64),kind:'money'}}),{status:409});
 x.setCaller({uid:'teacher',auth_time:Math.floor(x.clock()/1000)});
 await assert.rejects(migrateSchool({...x,token:'fixture',body:{schoolId:'A',hash,kind:'money'}}),{status:403});
 x.setCaller({uid:'owner',auth_time:Math.floor(x.clock()/1000)});
 await migrateSchool({...x,token:'fixture',body:{schoolId:'A',hash,kind:'money'}});
 assert.equal(x.get(x.school+'/moneySchemaVersion'),2);assert.equal(x.get(x.school+'/students/s/feeBalancePaise'),1234);
 assert.equal(x.get(x.school+'/students/s/feeBalance'),12.34);
 assert.equal(Object.values(x.get(x.school+'/auditLogs'))[0].action,'MIGRATE_INTEGER_PAISE');
 await assert.rejects(migrateSchool({...x,token:'fixture',body:{schoolId:'A',hash,kind:'money'}}),{status:409});
});
test('roster mode requires a verified synchronizer and copies no financial data',async()=>{
 const x=fixture(),hash=fingerprint(x.get(x.school));
 await assert.rejects(migrateSchool({...x,token:'fixture',body:{schoolId:'A',hash,kind:'roster'}}),{status:503});
 await migrateSchool({...x,token:'fixture',body:{schoolId:'A',hash,kind:'roster'},rosterSyncVerified:true});
 assert.deepEqual(x.get(x.school+'/teacherRoster/s'),{name:'Fixture',className:'7th'});
 x.set(x.school+'/students/s/className','8th');await syncTeacherRoster(x.db.ref(x.school),'s');
 assert.equal(x.get(x.school+'/teacherRoster/s/className'),'8th');
 x.set(x.school+'/students/s',null);await syncTeacherRoster(x.db.ref(x.school),'s');
 assert.equal(x.get(x.school+'/teacherRoster/s'),null);
});
test('Founder close preserves financial records and rejects a stale reviewed snapshot',async()=>{
 const x=fixture(),hash=fingerprint(x.get(x.school)),body={schoolId:'A',hash,ending:'2026',next:'2027',last:'8th',choices:{s:'Promote'}};
 await closeSchoolSession({...x,token:'fixture',body});
 assert.equal(x.get(x.school+'/students/s/className'),'8th');assert.equal(x.get(x.school+'/students/s/feeBalance'),12.34);
 assert.equal(x.get(x.school+'/archives/2026/students/s/className'),'7th');
 await assert.rejects(closeSchoolSession({...x,token:'fixture',body}),{status:409});
});
test('administrator deletion preserves school records and cannot remove the last administrator',async()=>{
 const x=fixture();
 const before=structuredClone(x.get(x.school));
 await deleteSchoolAdmin({...x,token:'fixture',requestId:'request1'});
 assert.equal(x.deleted(),1);assert.equal(x.get('user_roles/old'),null);
 assert.equal(x.get('admin_deletion_requests/request1/status'),'completed');
 assert.deepEqual(x.get(x.school),before);
 const y=fixture();y.set('user_roles/replacement',null);
 await assert.rejects(deleteSchoolAdmin({...y,token:'fixture',requestId:'request1'}),{status:409});
 assert.equal(y.deleted(),0);assert.equal(y.get('user_roles/old/role'),'admin');
});

test('Founder explicitly recovers a reserved deletion after Auth completed but cleanup failed',async()=>{
 const x=fixture(),original=x.auth.deleteUser;let missing=false;
 x.auth.deleteUser=async uid=>{await original(uid);missing=true;throw Object.assign(Error('connection lost after deletion'),{code:'test/network'});};
 x.auth.getUser=async()=>{if(missing)throw Object.assign(Error('not found'),{code:'auth/user-not-found'});return {email:'admin.a@edupulse.app'};};
 await assert.rejects(deleteSchoolAdmin({...x,token:'fixture',requestId:'request1'}));
 assert.equal(x.get('admin_deletion_requests/request1/status'),'needs_review');
 assert.equal(x.get('user_roles/old/role'),'deletion_pending');
 await recoverSchoolAdminDeletion({...x,token:'fixture',requestId:'request1'});
 assert.equal(x.deleted(),1);assert.equal(x.get('user_roles/old'),null);
 assert.equal(x.get('admin_deletion_requests/request1/status'),'completed');
 assert.equal(x.get('admin_deletion_school_locks/A'),null);
 await recoverSchoolAdminDeletion({...x,token:'fixture',requestId:'request1'});
 assert.equal(x.deleted(),1);
});

test('missing school restore is Founder-only, paused, atomic and cannot overwrite',async()=>{
 const {restoreMissingSchool}=require('./account-service/school-restore.cjs');
 const x=fixture(),backup={formatVersion:1,schoolCode:'B',exportedAt:new Date(x.clock()).toISOString(),school:{name:'Recovered',status:'Active',receiptCounter:110,students:{s:{name:'Pupil',className:'8th',feeBalance:25}},licensedInstallations:{device:{enabled:true}},auditLogs:{old:{action:'OLD'}}}};
 const body={backup};
 x.setCaller({uid:'teacher',auth_time:Math.floor(x.clock()/1000)});
 await assert.rejects(restoreMissingSchool({...x,token:'fixture',body}),{status:403});
 x.setCaller({uid:'owner',auth_time:Math.floor(x.clock()/1000)});
 x.set('user_roles/orphan',{schoolId:'B',role:'admin'});
 await assert.rejects(restoreMissingSchool({...x,token:'fixture',body}),{status:409});
 x.set('user_roles/orphan',null);
 await restoreMissingSchool({...x,token:'fixture',body});
 const b=x.get('schools_platform_v1/schools/B');
 assert.equal(b.status,'Paused');assert.equal(b.installationEnforced,true);assert.equal(b.installationEnrollmentOpen,false);assert.equal(b.licensedInstallations,undefined);assert.equal(b.students.s.feeBalance,25);assert.equal(b.teacherRoster.s.feeBalance,undefined);assert.equal(b.auditLogs.old.action,'OLD');
 await assert.rejects(restoreMissingSchool({...x,token:'fixture',body}),{status:409});
 assert.deepEqual(x.get('schools_platform_v1/schools/B'),b);
});
test('encrypted backup round trip and invalid password or modified ciphertext rejection',async()=>{
 const {encryptSchoolBackup,decryptSchoolBackup}=require('../founder/web/school-export.js');
 const backup={formatVersion:1,schoolCode:'A',school:{name:'Fixture'}},phrase='fixture-passphrase-123';
 const e=await encryptSchoolBackup(backup,phrase);
 assert.equal(JSON.stringify(e).includes('Fixture'),false);
 assert.deepEqual(await decryptSchoolBackup(e,phrase),backup);
 await assert.rejects(decryptSchoolBackup(e,'incorrect-passphrase'),/Wrong passphrase/);
 const bytes=Buffer.from(e.ciphertext,'base64');bytes[0]^=1;
 await assert.rejects(decryptSchoolBackup({...e,ciphertext:bytes.toString('base64')},phrase),/damaged backup/);
});

test('Large school recovery preserves registers and money, blocks stale roles and isolates the teacher roster',async()=>{
 const {encryptSchoolBackup,decryptSchoolBackup}=require('../founder/web/school-export.js');
 const {restoreMissingSchool}=require('./account-service/school-restore.cjs');
 const x=fixture(),school={code:'A',name:'Synthetic A',academicSession:'2026',status:'Active',receiptCounter:1600,
   pendingInstallations:{future:{enabled:false}},licensedInstallations:{old:{enabled:true}},
   students:{},payments:{},attendance:{Morning:{},Afternoon:{}},attendanceByStudent:{},auditLogs:{history:{action:'OPEN'}}};
 for(let i=0;i<1500;i++){
  const id='s'+i;
  school.students[id]={id,admNo:'A'+i,name:'Example '+i,className:'5th',feeBalance:(120050+i)/100,totalPaid:11.25,monthlyFee:100,transportFee:0};
  school.payments[id]={p:{type:'PAYMENT',receiptNo:'R-'+(101+i),amountPaise:1125}};
  school.attendance.Morning[id]='P';school.attendance.Afternoon[id]=i%2?'P':'A';
  school.attendanceByStudent[id]={Morning:'P',Afternoon:school.attendance.Afternoon[id]};
 }
 x.set(x.school,school);
 for(const kind of ['money','roster']){
  await migrateSchool({...x,token:'fixture',rosterSyncVerified:true,body:{schoolId:'A',hash:fingerprint(x.get(x.school)),kind}});
 }
 const migrated=x.get(x.school),backup={formatVersion:1,schoolCode:'A',school:migrated,exportedAt:new Date(x.clock()).toISOString()};
 const phrase='only-for-generated-data';
 const encrypted=await encryptSchoolBackup(backup,phrase);
 const restored=await decryptSchoolBackup(encrypted,phrase);
 assert.deepEqual(restored,backup);
 const y=fixture(),request={...y,token:'fixture',body:{backup:restored}};
 y.set(y.school,null);
 await assert.rejects(restoreMissingSchool(request),{status:409});
 assert.equal(y.get(y.school),null);
 y.set('user_roles',{other:{schoolId:'OTHER',role:'admin'}});
 await restoreMissingSchool(request);
 const output=y.get(y.school);
 assert.equal(output.status,'Paused');assert.ok(output.licenseExpiresAt<y.clock());
 assert.equal(output.installationEnforced,true);assert.equal(output.installationEnrollmentOpen,false);
 for(const k of ['pendingInstallations','licensedInstallations'])assert.equal(output[k],undefined);
 for(const k of ['payments','students','receiptCounter','attendance','attendanceByStudent','academicSession'])assert.deepEqual(output[k],migrated[k]);
 assert.equal(output.auditLogs.history.action,'OPEN');
 assert.equal(Object.keys(output.teacherRoster).length,1500);
 for(let i=0;i<1500;i++){
  const id='s'+i;
  assert.equal(output.students[id].feeBalancePaise,120050+i);
  assert.equal(output.students[id].totalPaidPaise,1125);
  assert.deepEqual(output.teacherRoster[id],{id,admNo:'A'+i,name:'Example '+i,className:'5th'});
 }
 await assert.rejects(restoreMissingSchool(request),{status:409});
 assert.deepEqual(y.get(y.school),output);
 assert.deepEqual(y.get('user_roles'),{other:{schoolId:'OTHER',role:'admin'}});
});
