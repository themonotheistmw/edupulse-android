'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const html=require('node:fs').readFileSync('app/src/main/assets/index.html','utf8');
const code=html.slice(html.indexOf('    const pendingSchoolResets'),html.indexOf('    async function renderAdminLoginsModule'));
function fixture(mode){
 let resume;const stall=()=>new Promise(resolve=>{resume=resolve});
 const requests=[],status={},button={},state={schoolId:'A',user:{uid:'admin'}};
 const form={isConnected:true,dataset:{resetLogin:'teacher'},querySelector:k=>k==='button'?button:status,
   elements:{own:{value:'fixture'},nextPin:{value:'123456'}},reset(){this.elements.own.value=this.elements.nextPin.value=''}};
 const user={uid:'admin',email:'fixture@example.test',reauthenticateWithCredential:async()=>{
   if(mode==='slowAuth')return stall();if(mode==='deny')throw Error();if(mode==='switch')state.schoolId='B';
 },getIdToken:async()=>{if(mode==='slowToken')return stall();if(mode==='detach')form.isConnected=false;return 'example'}};
 const fetch=async(url,o)=>{
   requests.push([url,o]);assert.equal(o.redirect,'error');
   if(mode==='timeout'+requests.length)return new Promise((_,reject)=>o.signal.addEventListener('abort',()=>reject(Error())));
   if(requests.length===1)return {status:mode==='down'?503:204};
   return {status:mode};
 };
 const submit=vm.runInNewContext(code+'\nsubmitSchoolReset',{auth:{currentUser:user},state,schoolSubscriptionEpoch:1,
 firebase:{auth:{EmailAuthProvider:{credential:()=>({})}}},fetch,AbortController,clearTimeout,
 setTimeout:(cb,n)=>setTimeout(cb,5)});
 return {requests,status,button,form,state,resume:()=>resume("late"),run:()=>submit(form,'A','admin',1)};
}
for(const mode of ['timeout1','timeout2','switch','detach','deny','down',204,401,403,409,429,503]){
 test('PIN response '+mode,async()=>{
  const f=fixture(mode);await f.run();
  const sent=typeof mode==='number'||mode==='timeout2';
  assert.equal(f.requests.length,sent?2:1);
  assert.equal(f.requests[0][0],'https://edupulse-pin-reset.onrender.com/installationHealth');
  assert.equal(f.requests[0][1].headers,undefined);assert.equal(f.requests[0][1].body,undefined);
  assert.equal(f.button.disabled,false);assert.equal(f.form.elements.nextPin.value,'');assert.equal(f.form.elements.own.value,'');
  assert.equal(f.status.textContent.startsWith('PIN changed.'),mode===204);
  if(sent){
   const [url,options]=f.requests[1];assert.ok(url.endsWith('/resetSchoolPin'));assert.equal(options.method,'POST');
   assert.deepEqual(JSON.parse(options.body),{uid:'teacher',schoolId:'A',pin:'123456'});
   if(mode==='timeout2'||mode===503)assert.match(f.status.textContent,/unconfirmed/);
  }
 });
}
test('two submissions start one operation',async()=>{
 const f=fixture(204);await Promise.all([f.run(),f.run()]);assert.equal(f.requests.length,2);assert.match(f.status.textContent,/PIN changed/);
});

for(const mode of ['slowAuth','slowToken']){
 test(mode+' timeout releases the form and ignores late completion',async()=>{
  const f=fixture(mode);await f.run();
  assert.equal(f.requests.length,1);assert.match(f.status.textContent,/No PIN change sent/);
  assert.equal(f.button.disabled,false);assert.equal(f.form.elements.own.value,'');
  assert.equal(f.form.elements.nextPin.value,'');
  f.resume();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.requests.length,1);
 });
}
test('stale school context clears both fields before any request',async()=>{
 const f=fixture(204);f.state.schoolId='B';await f.run();
 assert.equal(f.requests.length,0);assert.equal(f.form.elements.own.value,'');assert.equal(f.form.elements.nextPin.value,'');
});
