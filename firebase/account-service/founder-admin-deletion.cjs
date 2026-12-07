'use strict';
// Authenticated deletion workflow; no shell access or hard-coded Founder email.
const {randomUUID}=require('node:crypto');
const valid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const fail=status=>Object.assign(Error('Administrator deletion unavailable'),{status});
async function deleteSchoolAdmin({auth,db,token,requestId,clock=Date.now}){
 if(!valid(requestId))throw fail(400);
 const caller=await auth.verifyIdToken(token,true).catch(()=>{throw fail(401)});
 const age=Math.floor(clock()/1000)-caller.auth_time;
 if(!Number.isFinite(age)||age<0||age>300||(await db.ref('founders/'+caller.uid).get()).val()!==true)throw fail(403);
 const request=db.ref('admin_deletion_requests/'+requestId);
 const q=(await request.get()).val();
 if(!q||q.founderUid!==caller.uid||!valid(q.schoolId)||!valid(q.targetUid)||q.targetUid===caller.uid||typeof q.targetEmail!=='string')throw fail(403);
 if(q.status==='completed'){
   const oldLock=db.ref('admin_deletion_school_locks/'+q.schoolId);
   await oldLock.transaction(v=>v?.requestId===requestId?null:undefined);
   return;
 }
 if(q.status!=='pending'||!Number.isFinite(q.createdAt)||clock()-q.createdAt>900000||q.createdAt>clock())throw fail(409);
 if((await db.ref('founders/'+q.targetUid).get()).val()===true)throw fail(403);
 const target=await auth.getUser(q.targetUid).catch(()=>{throw fail(409)});
 if(String(target.email||'').toLowerCase()!==q.targetEmail.toLowerCase())throw fail(409);
 const lock=db.ref('admin_deletion_school_locks/'+q.schoolId);
 const operationId=randomUUID();
 const claimed=await lock.transaction(v=>v==null?{requestId,operationId,at:clock()}:undefined);
 if(!claimed.committed||claimed.snapshot?.val()?.operationId!==operationId)throw fail(409);
 const audit=db.ref('admin_deletion_audit/'+requestId);
 const roles=db.ref('user_roles');
 let reserved=false;
 try {
   if((await db.ref('founders/'+caller.uid).get()).val()!==true||(await db.ref('founders/'+q.targetUid).get()).val()===true)throw fail(403);
   const current=(await roles.child(q.targetUid).get()).val();
   if(current?.role!=='admin'||current.schoolId!==q.schoolId)throw fail(409);
   const status=await request.child('status').transaction(v=>v==='pending'?'processing':undefined);
   if(!status.committed)throw fail(409);
   await audit.set({requestId,operationId,founderUid:caller.uid,targetUid:q.targetUid,schoolId:q.schoolId,targetEmail:q.targetEmail,roleSnapshot:current,status:'processing',startedAt:clock()});
   // Atomically reserve removal across all school administrators. A concurrent
   // request cannot delete the final administrator. A tombstone denies school access.
   const tx=await roles.transaction(v=>{
     if(!v||v[q.targetUid]?.role!=='admin'||v[q.targetUid]?.schoolId!==q.schoolId||
         !Object.entries(v).some(([uid,r])=>uid!==q.targetUid&&r?.schoolId===q.schoolId&&r?.role==='admin'))return undefined;
     return {...v,[q.targetUid]:{role:'deletion_pending',schoolId:q.schoolId,operationId}};
   });
   if(!tx.committed||tx.snapshot.val()?.[q.targetUid]?.operationId!==operationId)throw fail(409);
   reserved=true;
   // Verify the reservation and protected Founder identities again immediately before deletion.
   if((await roles.child(q.targetUid).get()).val()?.operationId!==operationId||
      (await db.ref('founders/'+q.targetUid).get()).val()===true||
      (await db.ref('founders/'+caller.uid).get()).val()!==true)throw fail(409);
   await auth.updateUser(q.targetUid,{disabled:true});
   await auth.deleteUser(q.targetUid);
   const cleanup=await roles.child(q.targetUid).transaction(v=>v?.operationId===operationId?null:undefined);
   if(!cleanup.committed)throw fail(409);
   const founders=(await db.ref('founders').get()).val()||{};
   const patch={['admin_deletion_requests/'+requestId+'/status']:'completed',['admin_deletion_audit/'+requestId+'/status']:'completed',['admin_deletion_audit/'+requestId+'/completedAt']:clock()};
   for(const [uid,enabled] of Object.entries(founders))if(enabled===true)patch['founder_credential_vault_v2/'+uid+'/entries/'+q.targetUid]=null;
   await db.ref().update(patch);
 } catch(err){
   // Keep an uncertain operation durably recorded and locked; never retry irreversible work automatically.
   try{await audit.update({status:'needs_review',failedAt:clock(),reserved});await request.child('status').set('needs_review');}catch{}
   if(!reserved)await lock.transaction(v=>v?.operationId===operationId?null:undefined);
   throw err;
 }
 await lock.transaction(v=>v?.operationId===operationId?null:undefined);
}
// Explicit Founder recovery of a failed, durably reserved deletion. Never
// infer Auth deletion from a timeout; only the provider's user-not-found result.
async function recoverSchoolAdminDeletion({auth,db,token,requestId,clock=Date.now}){
 if(!valid(requestId))throw fail(400);
 const caller=await auth.verifyIdToken(token,true).catch(()=>{throw fail(401)});
 const age=Math.floor(clock()/1000)-caller.auth_time;
 if(!Number.isFinite(age)||age<0||age>300||(await db.ref('founders/'+caller.uid).get()).val()!==true)throw fail(403);
 const request=db.ref('admin_deletion_requests/'+requestId),audit=db.ref('admin_deletion_audit/'+requestId);
 const q=(await request.get()).val(),a=(await audit.get()).val();
 if(!q||q.founderUid!==caller.uid||!valid(q.schoolId)||!valid(q.targetUid)||q.targetUid===caller.uid)throw fail(403);
 const lock=db.ref('admin_deletion_school_locks/'+q.schoolId);
 if(q.status==='completed'){await lock.transaction(v=>v?.requestId===requestId?null:undefined);return;}
 if(!a||q.status!=='needs_review'||a.status!=='needs_review'||a.reserved!==true||a.targetUid!==q.targetUid||a.schoolId!==q.schoolId||!valid(a.operationId))throw fail(409);
 const expected=a.operationId, held=(await lock.get()).val();
 if(held?.requestId!==requestId||held.operationId!==expected)throw fail(409);
 const claim=await request.child('status').transaction(v=>v==='needs_review'?'reconciling':undefined);
 if(!claim.committed)throw fail(409);
 const roles=db.ref('user_roles'),roleRef=roles.child(q.targetUid);
 try {
   if((await db.ref('founders/'+caller.uid).get()).val()!==true||(await db.ref('founders/'+q.targetUid).get()).val()===true)throw fail(403);
   const all=(await roles.get()).val()||{};
   if(!Object.entries(all).some(([uid,r])=>uid!==q.targetUid&&r?.schoolId===q.schoolId&&r?.role==='admin'))throw fail(409);
   const role=all[q.targetUid];
   if(role&&(role.role!=='deletion_pending'||role.operationId!==expected||role.schoolId!==q.schoolId))throw fail(409);
   let target;
   try{target=await auth.getUser(q.targetUid);}catch(err){if(err.code!=='auth/user-not-found')throw err;}
   if(target){
     if(!role||String(target.email||'').toLowerCase()!==q.targetEmail.toLowerCase())throw fail(409);
     if((await roleRef.get()).val()?.operationId!==expected||(await db.ref('founders/'+q.targetUid).get()).val()===true||(await db.ref('founders/'+caller.uid).get()).val()!==true)throw fail(409);
     await auth.updateUser(q.targetUid,{disabled:true});
     try{await auth.deleteUser(q.targetUid);}catch(err){if(err.code!=='auth/user-not-found')throw err;}
   }
   const cleanup=await roleRef.transaction(v=>v==null||v?.operationId===expected?null:undefined);
   if(!cleanup.committed)throw fail(409);
   const founders=(await db.ref('founders').get()).val()||{};
   const patch={['admin_deletion_requests/'+requestId+'/status']:'completed',['admin_deletion_audit/'+requestId+'/status']:'completed',['admin_deletion_audit/'+requestId+'/completedAt']:clock(),['admin_deletion_audit/'+requestId+'/recoveredAt']:clock()};
   for(const [uid,enabled] of Object.entries(founders))if(enabled===true)patch['founder_credential_vault_v2/'+uid+'/entries/'+q.targetUid]=null;
   await db.ref().update(patch);
 }catch(err){
   // A retry can only continue this exact reserved operation after another explicit confirmation.
   try{await audit.update({status:'needs_review',failedAt:clock(),reserved:true});await request.child('status').set('needs_review');}catch{}
   throw err;
 }
 await lock.transaction(v=>v?.operationId===expected?null:undefined);
}
module.exports={deleteSchoolAdmin,recoverSchoolAdminDeletion};
