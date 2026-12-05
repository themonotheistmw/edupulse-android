'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {resetPin} = require('./account-service/reset.cjs');

function fixture() {
  let now = Date.now(), lock = null, password = 'old', updates = 0, failAudit = false, transitionMode;
  const values = {'schools_platform_v1/appConfig/pinResetEnabled':true,'user_roles/admin':{role:'admin',schoolId:'A'},'user_roles/teacher':{role:'teacher',schoolId:'A',displayName:'Example'},'schools_platform_v1/schools/A/status':'Active'};
  const auth = {
    verifyIdToken:async()=>({uid:'admin',auth_time:Math.floor(now/1000)}),
    getUser:async()=>({email:'teacher.a.example@edupulse.app'}),
    updateUser:async(uid,data)=>{assert.equal(lock?.phase,'auth_pending');updates++;password=data.password;}
  };
  const db = {ref(path='') {
    if(path==='credential_reset_locks/teacher') return {get:async()=>({val:()=>lock}),transaction:async fn=>{if(lock?.phase==='reserved' && transitionMode==='cold'){assert.equal(fn(null),null);transitionMode=undefined;}const next=fn(lock);if(next===undefined)return {committed:false};lock=next;if(next?.phase==='auth_pending' && transitionMode){const mode=transitionMode;transitionMode=undefined;return {committed:true,snapshot:{val:()=>mode==='null'?null:{...lock,operation:'other'}}};}return {committed:true,snapshot:{val:()=>lock}};}};
    return {get:async()=>({val:()=>values[path]}),push:()=>({key:'audit',update:async()=>{if(failAudit)throw Error('audit unavailable');}}),update:async()=>{if(path?.includes('/auditLogs/') && failAudit)throw Error('audit unavailable');}};
  }};
  const args={auth,db,uid:'teacher',pin:'123456',schoolId:'A',token:'demo',clock:()=>now};
  return {args,auth,values,mode:value=>transitionMode=value,seed:value=>lock=value,advance:ms=>now+=ms,lock:()=>lock,password:()=>password,updates:()=>updates,failAudit:value=>failAudit=value ?? true};
}
test('stalled reset cannot be overtaken after legacy lock expiry',async()=>{
  const x=fixture();
  let entered, release;
  const started=new Promise(r=>entered=r), gate=new Promise(r=>release=r);
  x.auth.updateUser=async()=>{entered();await gate;};
  const a=resetPin(x.args);
  await started;
  x.advance(61000);
  await assert.rejects(resetPin({...x.args,pin:'654321'}),{status:429});
  release(); await a;
  assert.equal(x.lock().phase,'completed');
});
test('confirmed Auth update survives audit failure without retrying password',async()=>{
  const x=fixture();x.failAudit();
  await resetPin(x.args);
  assert.equal(x.password(),'123456');
  assert.equal(x.lock().phase,'auth_committed');
  x.advance(61000);
  x.failAudit(false);
  await assert.rejects(resetPin(x.args),{status:429});
  assert.equal(x.lock().phase,'completed');
  assert.equal(x.updates(),1);
});
test('uncertain Auth outcome retains a nonexpiring lock',async()=>{
  const x=fixture();x.auth.updateUser=async()=>{throw Error('network interrupted');};
  await assert.rejects(resetPin(x.args),/network/);
  assert.equal(x.lock().phase,'auth_pending');
  x.advance(61000);
  await assert.rejects(resetPin(x.args),{status:429});
});
test('backend token and lookup errors are not mapped to invalid credentials',async()=>{
  const x=fixture();x.auth.verifyIdToken=async()=>{throw Object.assign(Error('backend unavailable'),{code:'auth/internal-error'});};
  await assert.rejects(resetPin(x.args),e=>e.code==='auth/internal-error'&&!e.status);
  const y=fixture();y.auth.getUser=async()=>{throw Object.assign(Error('backend unavailable'),{code:'auth/internal-error'});};
  await assert.rejects(resetPin(y.args),e=>e.code==='auth/internal-error'&&!e.status);
});
test('feature flag checked before privileged write',async()=>{
  const x=fixture();const original=x.args.db.ref.bind(x.args.db);
  x.args.db.ref=(path)=>path===undefined?{update:async()=>{x.values['schools_platform_v1/appConfig/pinResetEnabled']=false;}}:original(path);
  await assert.rejects(resetPin(x.args),{status:403});assert.equal(x.updates(),0);assert.equal(x.lock(),null);
});

test('cold cache retries against owned reservation',async()=>{
  const x=fixture();x.mode('cold');await resetPin(x.args);assert.equal(x.updates(),1);
});
for(const mode of ['null','foreign']) test('rejects '+mode+' committed ownership snapshot before Auth',async()=>{
  const x=fixture();x.mode(mode);await assert.rejects(resetPin(x.args),{status:409});assert.equal(x.updates(),0);
});
test('expired pre-Auth reservation can be reclaimed',async()=>{
  const x=fixture();x.seed({phase:'reserved',operation:'abandoned',at:x.args.clock()-61000});await resetPin(x.args);assert.equal(x.updates(),1);assert.equal(x.lock().phase,'completed');
});
test('superseded reservation cannot mutate vault or perform Auth or clear successor lock',async()=>{
  const x=fixture();const original=x.args.db.ref.bind(x.args.db);let vaultWrites=0;
  x.args.db.ref=(path)=>path==='founders'?{get:async()=>{x.seed({phase:'reserved',operation:'successor',at:x.args.clock()});return {val:()=>({})};}}:path===undefined?{update:async()=>{vaultWrites++;}}:original(path);
  await assert.rejects(resetPin(x.args),{status:409});assert.equal(x.updates(),0);assert.equal(vaultWrites,0);assert.equal(x.lock().operation,'successor');
});
test('vault invalidation runs only under nonexpiring owned lock',async()=>{
  const x=fixture();const original=x.args.db.ref.bind(x.args.db);
  x.args.db.ref=(path)=>path===undefined?{update:async()=>{assert.equal(x.lock().phase,'auth_pending');x.advance(61000);await assert.rejects(resetPin(x.args),{status:429});}}:original(path);
  await resetPin(x.args);assert.equal(x.updates(),1);
});
