'use strict';
const {createPublicKey,createHash,verify,randomBytes}=require('node:crypto');
const fail=status=>Object.assign(Error('Installation authorization unavailable'),{status});
const validSchool=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(s);
function installationKey(encoded){
 if(typeof encoded!=='string'||encoded.length>512||!(/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)))throw fail(400);
 try{
   const raw=Buffer.from(encoded,'base64'), key=createPublicKey({key:raw,format:'der',type:'spki'});
   if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails.namedCurve!=='prime256v1')throw Error();
   const canonical=key.export({format:'der',type:'spki'});
   if(!canonical.equals(raw))throw Error();
   return {key,id:createHash('sha256').update(raw).digest('hex'),encoded:raw.toString('base64')};
 }catch{throw fail(400)}
}
const approved=(r,now)=>r?.enabled===true&&Number.isFinite(r.expiresAt)&&r.expiresAt>now;
async function context(auth,db,token,schoolId,clock){
 if(!validSchool(schoolId))throw fail(400);
 const caller=await auth.verifyIdToken(token,true).catch(()=>{throw fail(401)});
 const schoolRef=db.ref('schools_platform_v1/schools/'+schoolId);
 const [role,status,expiry,enforced,enrollment]=await Promise.all([
  db.ref('user_roles/'+caller.uid).get(),schoolRef.child('status').get(),schoolRef.child('licenseExpiresAt').get(),
  schoolRef.child('installationEnforced').get(),schoolRef.child('installationEnrollmentOpen').get()]);
 if(role.val()?.schoolId!==schoolId||!['admin','teacher','accountant','parent'].includes(role.val()?.role)||
    status.val()!=='Active'||(expiry.val()!=null&&(!Number.isFinite(expiry.val())||expiry.val()<=clock()))||
    (enforced.val()!==true&&enrollment.val()!==true))throw fail(403);
 return {caller,schoolRef,enrollmentOpen:enrollment.val()===true};
}
async function beginInstallation({auth,db,token,schoolId,publicKey,clock=Date.now}){
 const {caller,schoolRef,enrollmentOpen}=await context(auth,db,token,schoolId,clock);
 const k=installationKey(publicKey);
 const registration=(await schoolRef.child('licensedInstallations').child(k.id).get()).val();
 if(!approved(registration,clock())||registration.publicKey!==k.encoded){
   if(!enrollmentOpen)throw fail(403);
   const request=schoolRef.child('pendingInstallations').child(k.id);
   const current=(await request.get()).val();
   if(!current){
     const cooldown=db.ref('installation_request_cooldowns/'+caller.uid);
     const claim=await cooldown.transaction(v=>v==null||v<clock()-30000?clock():undefined);
     if(!claim.committed)throw fail(429);
     await request.transaction(v=>v==null?{publicKey:k.encoded,requestedBy:caller.uid,requestedAt:clock()}:undefined);
   }
   return {status:'pending',installationId:k.id};
 }
 const challenge=randomBytes(32).toString('hex');
 await db.ref('installation_challenges/'+caller.uid).set({schoolId,installationId:k.id,challenge,expiresAt:clock()+120000});
 return {status:'challenge',installationId:k.id,challenge};
}
async function finishInstallation({auth,db,token,schoolId,publicKey,challenge,signature,clock=Date.now}){
 const {caller,schoolRef}=await context(auth,db,token,schoolId,clock);
 const k=installationKey(publicKey);
 if(typeof challenge!=='string'||!(/^[a-f0-9]{64}$/.test(challenge))||typeof signature!=='string'||signature.length>256||!(/^[A-Za-z0-9+/]+={0,2}$/.test(signature)))throw fail(400);
 const challengeRef=db.ref('installation_challenges/'+caller.uid);
 const current=(await challengeRef.get()).val();
 const matches=c=>c?.schoolId===schoolId&&c.installationId===k.id&&c.challenge===challenge&&c.expiresAt>clock();
 if(!matches(current)||!verify('sha256',Buffer.from('EduPulse-install-v1:'+challenge),k.key,Buffer.from(signature,'base64')))throw fail(403);
 // RTDB transactions can initially receive null even when the server has data.
 // Let that tentative null reach the server for a compare-and-retry, but never
 // authorize a token from a null commit. Only our unique consumption marker wins.
 const attempt=randomBytes(32).toString('hex');
 const consumed=await challengeRef.transaction(c=>{
   if(c==null)return null;
   if(!matches(c))return undefined;
   return {consumedBy:attempt,expiresAt:c.expiresAt};
 },undefined,false);
 if(!consumed.committed||consumed.snapshot?.val()?.consumedBy!==attempt)throw fail(409);
 // Recheck authoritative role, school status and entitlement after challenge consumption.
 await context(auth,db,token,schoolId,clock);
 const registration=(await schoolRef.child('licensedInstallations').child(k.id).get()).val();
 if(!approved(registration,clock())||registration.publicKey!==k.encoded)throw fail(403);
 // Extra claims belong to this custom-token session, not global user claims.
 const customToken=await auth.createCustomToken(caller.uid,{edupulseInstallationId:k.id,edupulseInstallationSchool:schoolId});
 return {installationId:k.id,customToken};
}
async function installationAllowed(db,caller,schoolId,clock=Date.now){
 const school='schools_platform_v1/schools/'+schoolId;
 const [status,expiry,enforced]=await Promise.all(['status','licenseExpiresAt','installationEnforced'].map(k=>db.ref(school+'/'+k).get()));
 if(status.val()!=='Active'||(expiry.val()!=null&&(!Number.isFinite(expiry.val())||expiry.val()<=clock())))return false;
 if(enforced.val()!==true)return true;
 const id=caller.edupulseInstallationId;
 if(typeof id!=='string'||!(/^[a-f0-9]{64}$/.test(id))||caller.edupulseInstallationSchool!==schoolId)return false;
 return approved((await db.ref(school+'/licensedInstallations/'+id).get()).val(),clock());
}
module.exports={installationKey,approved,beginInstallation,finishInstallation,installationAllowed};
