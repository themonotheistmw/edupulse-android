'use strict';
const {createHash,randomUUID}=require('node:crypto');
const {sessionFingerprintInput}=require('./session-close.js');
const fail=status=>Object.assign(Error('School recovery unavailable'),{status});
const allowed=new Set('code name meta status schemaVersion moneySchemaVersion teacherRosterEnabled teacherRoster installationEnforced installationEnrollmentOpen pendingInstallations licensedInstallations receiptCounter licenseExpiresAt licenseChangeId statusChangeId createdAt academicSession terminalClass students marks payments attendance attendanceByStudent diaries billedMonths examConfigs classTeachers examDatesheet holidays timetable homeworkDone studentLeaves staffCheckins staffLeaves notices studentNotices expenses ledgerEntries payroll archives promotionPlan academicReceipts auditLogs parentMessages admissions gatePasses staff libraryBooks libraryIssues transport ptmSlots receiptAllocation receiptNumbers feeRecovery feeCancellations'.split(' '));
function validateTree(value,depth=0){
 if(depth>32)throw fail(400);
 if(value===null||typeof value==='boolean'||typeof value==='string')return;
 if(typeof value==='number'){if(!Number.isFinite(value))throw fail(400);return;}
 if(typeof value!=='object')throw fail(400);
 for(const [k,v] of Object.entries(value)){
  if(!k||k==='__proto__'||k==='constructor'||k==='prototype'||/[.#$\[\]\/\x00-\x1f\x7f]/.test(k))throw fail(400);
  validateTree(v,depth+1);
 }
}
async function restoreMissingSchool({auth,db,token,body,clock=Date.now}){
 const caller=await auth.verifyIdToken(token,true).catch(()=>{throw fail(401)});
 const age=Math.floor(clock()/1000)-caller.auth_time;
 if(!Number.isFinite(age)||age<0||age>300||(await db.ref('founders/'+caller.uid).get()).val()!==true)throw fail(403);
 const backup=body?.backup,code=backup?.schoolCode,school=backup?.school;
 if(backup?.formatVersion!==1||typeof code!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(code)||!school||typeof school!=='object'||Array.isArray(school)||typeof school.name!=='string'||!school.name.trim()||(school.code&&school.code!==code)||typeof backup.exportedAt!=='string'||!Number.isFinite(Date.parse(backup.exportedAt))||Buffer.byteLength(JSON.stringify(backup))>4*1024*1024)throw fail(400);
 validateTree(school);
 if(Object.keys(school).some(k=>!allowed.has(k)))throw fail(400);
 if(school.receiptCounter!=null&&(!Number.isSafeInteger(school.receiptCounter)||school.receiptCounter<100))throw fail(400);
 const roles=(await db.ref('user_roles').get()).val()||{};
 if(Object.values(roles).some(r=>r?.schoolId===code))throw fail(409);
 const restored={...school,code,status:'Paused',installationEnforced:true,installationEnrollmentOpen:false,licenseExpiresAt:clock()-1};
 for(const key of ['pendingInstallations','licensedInstallations','licenseChangeId','statusChangeId','teacherRoster','promotionPlan'])delete restored[key];
 restored.teacherRosterEnabled=true;
 restored.teacherRoster=Object.fromEntries(Object.entries(school.students||{}).map(([id,pupil])=>[id,Object.fromEntries(['id','admNo','name','className','status','guardian','phone','routeId'].filter(k=>pupil?.[k]!=null).map(k=>[k,pupil[k]]))]));
 const auditId='restore_'+randomUUID(),hash=createHash('sha256').update(sessionFingerprintInput(backup)).digest('hex');
 restored.auditLogs={...school.auditLogs,[auditId]:{actorUid:caller.uid,role:'founder',action:'RESTORE_MISSING_SCHOOL',target:code,recordedAt:clock(),details:{hash,exportedAt:backup.exportedAt}}};
 if((await db.ref('founders/'+caller.uid).get()).val()!==true)throw fail(403);
 const tx=await db.ref('schools_platform_v1/schools/'+code).transaction(current=>current==null?restored:undefined,undefined,false);
 if(!tx.committed||tx.snapshot.val()?.auditLogs?.[auditId]?.details?.hash!==hash)throw fail(409);
 return {schoolId:code,status:'Paused'};
}
module.exports={restoreMissingSchool};
