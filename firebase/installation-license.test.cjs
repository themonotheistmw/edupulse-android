'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {installationKey,beginInstallation,finishInstallation,installationAllowed}=require('./account-service/installation-license.cjs');
function fixture({cold=false,loseChallenge=false}={}){
 const values=new Map(),now=Date.now(),base='schools_platform_v1/schools/A';
 function ref(p=''){return {child:k=>ref(p+'/'+k),get:async()=>({val:()=>values.get(p)??null}),set:async v=>values.set(p,v),transaction:async fn=>{
   if(p==='installation_challenges/user'&&cold){
     if(fn(null)===undefined)return{committed:false};
     if(loseChallenge)values.delete(p);
   }
   const v=fn(values.get(p)??null);
   if(v===undefined)return{committed:false};
   values.set(p,v);return{committed:true,snapshot:{val:()=>v}};
 }};}
 values.set('user_roles/user',{schoolId:'A',role:'teacher'});
 values.set(base+'/status','Active');values.set(base+'/installationEnforced',true);values.set(base+'/installationEnrollmentOpen',true);
 const auth={verifyIdToken:async()=>({uid:'user'}),createCustomToken:async(uid,claims)=>{assert.equal(uid,'user');return JSON.stringify(claims)}};
 const kp=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const publicKey=kp.publicKey.export({type:'spki',format:'der'}).toString('base64');
 const id=installationKey(publicKey).id;
 const args={auth,db:{ref},token:'test',schoolId:'A',publicKey,clock:()=>now};
 const approve=()=>values.set(base+'/licensedInstallations/'+id,{enabled:true,publicKey,expiresAt:now+60000});
 return{values,base,args,id,approve,sign:challenge=>sign('sha256',Buffer.from('EduPulse-install-v1:'+challenge),kp.privateKey).toString('base64')};
}
test('an unapproved installation cannot mint an authorized session; approval requires private-key proof',async()=>{
 const x=fixture(),p=await beginInstallation(x.args);
 assert.equal(p.status,'pending');assert.equal(p.installationId,x.id);
 assert.equal(x.values.get(x.base+'/pendingInstallations/'+x.id).publicKey,x.args.publicKey);
 x.approve();const o=await beginInstallation(x.args);
 assert.equal(o.status,'challenge');
 await assert.rejects(finishInstallation({...x.args,challenge:o.challenge,signature:'AAAA'}),{status:403});
 const answer=await finishInstallation({...x.args,challenge:o.challenge,signature:x.sign(o.challenge)});
 const claims=JSON.parse(answer.customToken);
 assert.deepEqual(claims,{edupulseInstallationId:x.id,edupulseInstallationSchool:'A'});
 assert.equal(await installationAllowed(x.args.db,claims,'A',x.args.clock),true);
 await assert.rejects(finishInstallation({...x.args,challenge:o.challenge,signature:x.sign(o.challenge)}),{status:403});
 x.values.set(x.base+'/licensedInstallations/'+x.id,{enabled:false});
 assert.equal(await installationAllowed(x.args.db,claims,'A',x.args.clock),false);
});
test('cross-school requests and expired school or device entitlements fail closed',async()=>{
 const x=fixture();x.approve();
 await assert.rejects(beginInstallation({...x.args,schoolId:'B'}),{status:403});
 await assert.rejects(beginInstallation({...x.args,publicKey:'AAAA'}),{status:400});
 const o=await beginInstallation(x.args);
 x.values.set(x.base+'/licensedInstallations/'+x.id,{enabled:true,publicKey:x.args.publicKey,expiresAt:x.args.clock()-1});
 await assert.rejects(finishInstallation({...x.args,challenge:o.challenge,signature:x.sign(o.challenge)}),{status:403});
 x.values.set(x.base+'/licenseExpiresAt',x.args.clock()-1);
 await assert.rejects(beginInstallation(x.args),{status:403});
});
test('legacy access remains unchanged, forged or absent claims are denied in enforced schools',async()=>{
 const x=fixture();x.approve();
 assert.equal(await installationAllowed(x.args.db,{},'A',x.args.clock),false);
 assert.equal(await installationAllowed(x.args.db,{edupulseInstallationId:x.id,edupulseInstallationSchool:'B'},'A',x.args.clock),false);
 x.values.set(x.base+'/installationEnforced',false);
 assert.equal(await installationAllowed(x.args.db,{},'A',x.args.clock),true);
});

test('cold RTDB cache retries against real challenge and only the unique winner receives a token',async()=>{
 const x=fixture({cold:true});x.approve();
 const o=await beginInstallation(x.args);
 const proof={...x.args,challenge:o.challenge,signature:x.sign(o.challenge)};
 const results=await Promise.allSettled([finishInstallation(proof),finishInstallation(proof)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const denied=results.find(r=>r.status==='rejected');
 assert.ok([403,409].includes(denied.reason.status));
 assert.match(x.values.get('installation_challenges/user').consumedBy,/^[a-f0-9]{64}$/);
});
test('a missing server challenge cannot authorize a token even if a null transaction commits',async()=>{
 const x=fixture({cold:true,loseChallenge:true});x.approve();
 const o=await beginInstallation(x.args);
 await assert.rejects(finishInstallation({...x.args,challenge:o.challenge,signature:x.sign(o.challenge)}),{status:409});
});

test('hosted service account signer is explicit and bound to the configured project',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'account-service/index.cjs'),'utf8');
 assert.match(source,/account\.project_id!==target/);
 assert.match(source,/options\.credential=cert\(account\)/);
 assert.match(source,/initializeApp\(options\)/);
});

test('closed enrollment rejects unknown devices but keeps approved devices usable',async()=>{
 const x=fixture();x.values.set(x.base+'/installationEnrollmentOpen',false);
 await assert.rejects(beginInstallation(x.args),{status:403});
 assert.equal(x.values.has(x.base+'/pendingInstallations/'+x.id),false);
 x.approve();assert.equal((await beginInstallation(x.args)).status,'challenge');
});
test('paused, missing, expired or revoked access fails closed for established claims',async()=>{
 const x=fixture();x.approve();const claims={edupulseInstallationId:x.id,edupulseInstallationSchool:'A'};
 assert.equal(await installationAllowed(x.args.db,claims,'A',x.args.clock),true);
 for(const status of ['Paused','Unknown',null]){
  x.values.set(x.base+'/status',status);
  assert.equal(await installationAllowed(x.args.db,claims,'A',x.args.clock),false);
  await assert.rejects(beginInstallation(x.args),{status:403});
 }
 x.values.set(x.base+'/status','Active');x.values.set(x.base+'/licenseExpiresAt',x.args.clock()-1);
 assert.equal(await installationAllowed(x.args.db,claims,'A',x.args.clock),false);
 x.values.delete(x.base+'/licenseExpiresAt');x.values.set(x.base+'/licensedInstallations/'+x.id,{enabled:true,expiresAt:x.args.clock()-1});
 assert.equal(await installationAllowed(x.args.db,claims,'A',x.args.clock),false);
});
