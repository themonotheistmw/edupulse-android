'use strict';
const {createHash}=require('node:crypto');
const {prepareSessionClose,commitSessionClose,sessionFingerprintInput}=require('./session-close.js');
const CLASSES=['Nursery','LKG','UKG','1st','2nd','3rd','4th','5th','6th','7th','8th','9th','10th'];
function reject(status){return Object.assign(Error('Operation unavailable'),{status});}
async function closeSchoolSession({auth,db,token,body,clock=Date.now}){
 const caller=await auth.verifyIdToken(token,true).catch(error=>{
   // QA diagnostics only; never log tokens, account details or provider messages.
   if(process.env.GCLOUD_PROJECT==='edupulse-pin-reset-qa'){
     const code=typeof error?.code==='string'&&/^[a-zA-Z0-9_/-]{1,80}$/.test(error.code)?error.code:'unknown';
     console.warn('QA_AUTH_VERIFY_FAILED',code);
   }
   throw reject(401);
 });
 const age=Math.floor(clock()/1000)-caller.auth_time;
 if(!Number.isFinite(age)||age<0||age>300||(await db.ref('founders/'+caller.uid).get()).val()!==true)throw reject(403);
 const {schoolId,ending,next,last,choices,hash}=body||{};
 if(typeof schoolId!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(schoolId)||typeof ending!=='string'||typeof next!=='string'||ending.length>80||next.length>80||!choices||typeof choices!=='object'||Array.isArray(choices)||!(/^[a-f0-9]{64}$/.test(hash||'')))throw reject(400);
 const school=db.ref('schools_platform_v1/schools/'+schoolId);
 const baseline=(await school.get()).val();
 if(!baseline)throw reject(404);
 if(createHash('sha256').update(sessionFingerprintInput(baseline)).digest('hex')!==hash)throw reject(409);
 let reviewed;
 try{reviewed=prepareSessionClose(baseline,ending,next,last,choices,CLASSES,caller.uid,clock())}catch{throw reject(409)}
 if((await db.ref('founders/'+caller.uid).get()).val()!==true)throw reject(403);
 const result=await commitSessionClose(school,baseline,reviewed);
 if(!result.committed)throw reject(409);
}
module.exports={closeSchoolSession};
