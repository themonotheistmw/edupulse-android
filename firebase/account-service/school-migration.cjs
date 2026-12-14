'use strict';
const {createHash}=require('node:crypto');
const {migrationPlan,teacherRoster}=require('./migration-preview.js');
const {sessionFingerprintInput}=require('./session-close.js');
const fail=status=>Object.assign(Error('Migration unavailable'),{status});
function fingerprint(value){return createHash('sha256').update(sessionFingerprintInput(value)).digest('hex')}
function applyPatch(snapshot,patch){
 const result=structuredClone(snapshot);
 for(const [path,value] of Object.entries(patch)){
   const parts=path.split('/');let cursor=result;
   for(const p of parts.slice(0,-1)){
     if(['__proto__','constructor','prototype'].includes(p))throw fail(400);
     if(!Object.hasOwn(cursor,p)||cursor[p]==null)cursor[p]={};
     if(typeof cursor[p]!=='object')throw fail(409);
     cursor=cursor[p];
   }
   const last=parts.at(-1);
   if(['__proto__','constructor','prototype'].includes(last))throw fail(400);
   cursor[last]=value;
 }
 return result;
}
async function migrateSchool({auth,db,token,body,clock=Date.now,rosterSyncVerified=false}){
 const actor=await auth.verifyIdToken(token,true).catch(()=>{throw fail(401)});
 const age=Math.floor(clock()/1000)-actor.auth_time;
 if(!Number.isFinite(age)||age<0||age>300||(await db.ref('founders/'+actor.uid).get()).val()!==true)throw fail(403);
 const {schoolId,hash,kind}=body||{};
 if(typeof schoolId!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(schoolId)||!(/^[a-f0-9]{64}$/.test(hash||''))||!['money','roster'].includes(kind))throw fail(400);
 if(kind==='roster'&&!rosterSyncVerified)throw fail(503);
 const school=db.ref('schools_platform_v1/schools/'+schoolId),before=(await school.get()).val();
 if(!before||fingerprint(before)!==hash)throw fail(409);
 // One atomic school transaction; no silent partial migration, no deletion of original amounts.
 const plan=kind==='money'?migrationPlan(before):null;
 if(plan&&!plan.ready)throw fail(409);
 const id=school.child('auditLogs').push().key;
 const reviewed=kind==='money'?{...applyPatch(before,plan.patch),moneySchemaVersion:2}:{...before,teacherRoster:teacherRoster(before.students),teacherRosterEnabled:true};
 reviewed.auditLogs={...(before.auditLogs||{}),[id]:{actorUid:actor.uid,role:'founder',action:kind==='money'?'MIGRATE_INTEGER_PAISE':'ENABLE_TEACHER_ROSTER',target:schoolId,recordedAt:clock(),details:{previousFingerprint:hash,proposedFields:plan?.proposedFields??Object.keys(reviewed.teacherRoster||{}).length}}};
 if((await db.ref('founders/'+actor.uid).get()).val()!==true)throw fail(403);
 const tx=await school.transaction(current=>current==null?null:fingerprint(current)===hash?reviewed:undefined,undefined,false);
 if(!tx.committed||tx.snapshot?.val()?.auditLogs?.[id]?.details?.previousFingerprint!==hash)throw fail(409);
 return {kind,schoolId};
}
module.exports={fingerprint,applyPatch,migrateSchool};
