const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
async function test(file,school,workspace=false){
 const html=fs.readFileSync(file,'utf8');
 const shell=html.slice(0,html.indexOf('<script src="https://www.gstatic.com'));
 const ids=new Map(),roles=[];
 const make=()=>({value:'',dataset:{}, events:{},setAttribute(){},replaceChildren(){},querySelector(){return null;},contains(){return false;},style:{},classList:{add(){},remove(){},toggle(){}},addEventListener(n,cb){this.events[n]=cb;}});
 for(const m of shell.matchAll(/\bid="([^"]+)"/g))ids.set(m[1],make());
 for(const m of shell.matchAll(/data-login-role="([^"]+)"/g)){const e=make();e.dataset.loginRole=m[1];roles.push(e);}
 const document={getElementById:k=>ids.get(k)||null,documentElement:make(),querySelectorAll:k=>k==='.login-role-pill'?roles:[]};
 let attempt,authChange,signOuts=0; const fixture=new Map();
 const auth={signOut:async()=>{signOuts++;await authChange(null);},onAuthStateChanged:fn=>{authChange=fn;return fn(null)},signInWithEmailAndPassword:async(e,p)=>{attempt=[e,p];throw Error('test login failure')}};
 const listeners = new Map(), reads = [];
 const firebase={apps:[],initializeApp:()=>({}),auth:()=>auth,database:()=>({ref:path=>({
   on:(event,fn)=>{listeners.set(path,fn);return fn;},off:()=>listeners.delete(path),
   once:async()=>{reads.push(path);return {val:()=>fixture.get(path),exists:()=>fixture.has(path)};}
 })})};
 let redirected, reloaded=false;
 const ctx=vm.createContext({document,firebase,URLSearchParams,clearTimeout,setTimeout,requestAnimationFrame:fn=>{fn();return 1;},tailwind:{},location:{protocol:'https:',origin:'https://test.local',pathname:workspace?'/assets/workspace/index.html':'/assets/index.html',search:'?school=A',replace:url=>{redirected=url},reload:()=>{reloaded=true}},localStorage:{getItem(){}},console});ctx.window=ctx;
 const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(s=>s.trim());
 for(const js of scripts)vm.runInContext(js,ctx,{filename:file});
 if(workspace){
  vm.runInContext('renderApp=()=>{};',ctx);
  fixture.set('schools_platform_v1/schools/A/name','Test school');
  await authChange({uid:'owner'});
  assert.equal(redirected,'../index.html');
  assert.equal(listeners.size,0);
  redirected=null; reads.length=0;
  fixture.set('founders/owner',true);
  await authChange({uid:'owner'});
  assert.equal(redirected,null);
  assert.equal(vm.runInContext('state.schoolId',ctx),'A');
  assert(!reads.includes('user_roles/owner'));
  assert(listeners.has('schools_platform_v1/schools/A/staff'));
  listeners.get('founders/owner')({val:()=>false});
  assert.equal(redirected,'../index.html');
  console.log('Founder workspace checks ownership, needs no school role and observes revocation');
  return;
 }
 if(school){
  assert.deepEqual(roles.map(b => b.dataset.loginRole), ['admin', 'accountant', 'teacher', 'parent']);
  for(const b of roles){
   const role=b.dataset.loginRole;
   b.events.click();
   assert.equal(ids.get('loginTeacherName').required,role==='admin'||role==='teacher'||role==='accountant');
   assert.equal(ids.get('loginAdmNo').required,role==='parent');
   ids.get('loginSchoolCode').value='TEST-01'; ids.get('loginPasscode').value='123456';
   ids.get('loginTeacherName').value='Test User';ids.get('loginAdmNo').value='A-10';
   await ids.get('formLogin').events.submit({preventDefault(){}});
   const name=role==='admin'?'admin.test01.testuser':role==='parent'?'parent.test01.a10':role+'.test01.testuser';
   assert.deepEqual(attempt,[name+'@edupulse.app','123456']);
  }
  roles.find(b => b.dataset.loginRole === 'admin').events.click();
  ids.get('loginTeacherName').value='teacher.test01.original@edupulse.app';
  const previousAttempt=attempt;
  await ids.get('formLogin').events.submit({preventDefault(){}});
  assert.deepEqual(attempt,previousAttempt,'A selected admin role must not attempt a teacher login');
  assert.match(ids.get('loginError').textContent,/Select the matching role/);
  roles.find(b => b.dataset.loginRole === 'teacher').events.click();
  await ids.get('formLogin').events.submit({preventDefault(){}});
  assert.deepEqual(attempt,['teacher.test01.original@edupulse.app','123456']);
  assert(ids.get('stuClass').innerHTML.includes('Nursery'));assert(ids.get('stuClass').innerHTML.includes('8th'));
  fixture.set('user_roles/test',{schoolId:'TEST-01',role:'parent'});await authChange({uid:'test'});
  assert.equal(signOuts,1);
  fixture.set('user_roles/test',{schoolId:'TEST-01',role:'teacher'});
  fixture.set('schools_platform_v1/schools/TEST-01/status','Paused');
  await authChange({uid:'test'});assert.equal(signOuts,2);assert.match(ids.get('loginError').textContent,/paused/);
  const controls = ['dCls','dDt','dTitle','dCw','dHw','dSub','formDiary','submitDiary'];
  for (const id of controls) ids.set(id,make());
  document.querySelector = () => ids.get('submitDiary');
  ctx.testPanel = { querySelectorAll(){return [];} };
  vm.runInContext("state.user={uid:'teacher'}; state.schoolId='TEST-01'; state.role='teacher'; renderDiary(testPanel)",ctx);
  ids.get('dCw').value = 'Subtract fractions'; ids.get('dCw').oninput();
  ids.get('dTitle').value = 'Fractions practice'; ids.get('dTitle').oninput();
  vm.runInContext("renderDiary(testPanel)",ctx);
  assert.equal(ids.get('dCw').value,'Subtract fractions');
  assert.equal(ids.get('dTitle').value,'Fractions practice');
  vm.runInContext("state.diaryClass='8th'; renderDiary(testPanel)",ctx);
  assert.equal(ids.get('dCw').value,'');
  assert.equal(ids.get('dTitle').value,'');
  vm.runInContext('renderApp=()=>{};',ctx);
  fixture.set('schools_platform_v1/schools/TEST-01/status','Active');
  await authChange({uid:'test'});
  const onRole=listeners.get('user_roles/test');
  onRole({val:()=>({schoolId:'TEST-01',role:'teacher',displayName:'Renamed'})});
  assert.equal(vm.runInContext('state.displayName',ctx),'Renamed');
  onRole({val:()=>({schoolId:'TEST-01',role:'admin'})});
  assert(reloaded);
  assert.equal(listeners.size,0);
 }else{
  ids.get('founderEmail').value='founder@example.test';ids.get('founderPassword').value='testonly';
  await ids.get('formFounderLogin').events.submit({preventDefault(){}});
  assert.deepEqual(attempt,['founder@example.test','testonly']);
  await authChange({uid:'test'});assert.equal(signOuts,1);assert.match(ids.get('loginErrorBox').textContent,/Access denied/);
 }
 console.log(file+': startup and sign-in handlers passed');
}
(async()=>{await test('app/src/main/assets/index.html',true); await test('founder/web/index.html',false); await test('app/src/main/assets/index.html',true,true);})().catch(e=>{console.error(e);process.exitCode=1});

