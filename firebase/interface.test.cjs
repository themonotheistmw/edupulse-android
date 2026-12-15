const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
async function test(file,school,workspace=false){
 const html=fs.readFileSync(file,'utf8');
 const shell=html.slice(0,html.indexOf('<script src="https://www.gstatic.com'));
 const ids=new Map(),roles=[];
 const make=()=>({value:'',dataset:{}, events:{},setAttribute(){},replaceChildren(){},style:{},classList:{add(){},remove(){},toggle(){}},addEventListener(n,cb){this.events[n]=cb;}});
 for(const m of shell.matchAll(/\bid="([^"]+)"/g))ids.set(m[1],make());
 for(const m of shell.matchAll(/data-login-role="([^"]+)"/g)){const e=make();e.dataset.loginRole=m[1];roles.push(e);}
 const document={getElementById:k=>ids.get(k)||null,documentElement:make(),querySelectorAll:k=>k==='.login-role-pill'?roles:[]};
 let attempt,authChange,signOuts=0,loginErrorCode; const fixture=new Map();
 const auth={signOut:async()=>{signOuts++;await authChange(null);},onAuthStateChanged:fn=>{authChange=fn;return fn(null)},signInWithEmailAndPassword:async(e,p)=>{attempt=[e,p];throw Object.assign(Error('test login failure'),{code:loginErrorCode})}};
 const listeners = new Map(), reads = [];
 const firebase={apps:[],initializeApp:()=>({}),auth:()=>auth,database:()=>({ref:path=>({
   on:(event,fn)=>{listeners.set(path,fn);return fn;},off:()=>listeners.delete(path),
   once:async()=>{reads.push(path);return {val:()=>fixture.get(path),exists:()=>fixture.has(path)};}
 })})};
 let redirected, reloaded=false;
 const localDrafts=new Map();
 const ctx=vm.createContext({document,firebase,URLSearchParams,clearTimeout,setTimeout,tailwind:{},location:{protocol:'https:',origin:'https://test.local',pathname:workspace?'/assets/workspace/index.html':'/assets/index.html',search:'?school=A',replace:url=>{redirected=url},reload:()=>{reloaded=true}},localStorage:{getItem:k=>localDrafts.get(k),setItem:(k,v)=>localDrafts.set(k,v),removeItem:k=>localDrafts.delete(k),key:i=>[...localDrafts.keys()][i],get length(){return localDrafts.size;}},console});ctx.window=ctx;
 const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(s=>s.trim());
 if(workspace)ctx.AndroidBridge={installedVersion:()=>'9.8.7'};
 for(const js of scripts)vm.runInContext(js,ctx,{filename:file});
 if(school){
  const gradleVersion=fs.readFileSync('app/build.gradle','utf8').match(/versionName\s+"([^"]+)"/)[1];
  assert.equal(ids.get('loginAppVersion')?.textContent,workspace?'9.8.7':gradleVersion,
    'School login should display the installed version or fall back to the release version');
  assert.doesNotMatch(shell,/EduPulse v\d+\.\d+\.\d+ • School ERP/);
 }
 assert.equal(vm.runInContext("ledgerCollection({type:'PAYMENT',amountPaise:50000})",ctx),500);
 assert.equal(vm.runInContext("ledgerCollection({type:'REVERSAL',amountPaise:50000})",ctx),-500);
 assert.equal(vm.runInContext("ledgerCollection({type:'WAIVER',amountPaise:2500})",ctx),0);
 assert.equal(vm.runInContext("ledgerWaiver({type:'WAIVER',amountPaise:2500})",ctx),25);
 assert.match(vm.runInContext("ledgerNotes({type:'WAIVER',amountPaise:2500})",ctx),/WAIVER INR 25.00/);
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
  assert(roles.length===4);
  assert.equal(ids.get('loginStaffNameLabel').textContent, 'Administrator Name');
  assert.equal(ids.get('loginTeacherName').required, true);
  assert.equal(ids.get('loginAdmNo').required, false);
  const teacherRows = make(), teacherStatus = make();
  teacherRows.querySelectorAll = () => [];
  ids.set('teacherListRows', teacherRows);
  ids.set('teacherListStatus', teacherStatus);
  const schoolDb = vm.runInContext('db',ctx);
  const originalRef = schoolDb.ref;
  let staffRoles = {};
  schoolDb.ref = () => ({
   orderByChild() { return this; }, equalTo() { return this; },
   async once() { if (!staffRoles) throw Error('offline'); return {val:()=>staffRoles}; }
  });
  ctx.panel = {};
  vm.runInContext("state.adminSubView='teachers';state.school.staff={a:{name:'Example',roleTitle:'Teacher'}}",ctx);
  await vm.runInContext('renderAdminHome(panel)',ctx);
  assert.match(teacherRows.innerHTML,/Register: Not assigned/);
  staffRoles = {one:{displayName:'Example',role:'teacher',loginEmail:'one@example.test'},
               two:{displayName:'Example',role:'teacher',loginEmail:'two@example.test'}};
  await vm.runInContext('renderAdminHome(panel)',ctx);
  assert.match(teacherRows.innerHTML,/one@example.test/);
  assert.match(teacherRows.innerHTML,/two@example.test/);
  vm.runInContext("state.school.timetable={Nursery:{Mon:{P1:{subject:'Math',teacher:'Example',teacherId:'a'},P2:{subject:'Ambiguous',teacher:'Example'}}}}",ctx);
  await vm.runInContext('renderAdminHome(panel)',ctx);
  assert.equal((teacherRows.innerHTML.match(/Subjects: Math/g)||[]).length,1);
  assert.doesNotMatch(teacherRows.innerHTML,/Subjects: Ambiguous/);
  const archive = {dataset:{archiveProfile:'a'}};
  teacherRows.querySelectorAll = () => [archive];
  let archived;
  const queryRoles = schoolDb.ref;
  schoolDb.ref = path => path === 'user_roles' ? queryRoles() : {
    transaction:async fn=>{archived=fn({name:'Example',roleTitle:'Teacher',baseSalary:10});return {committed:true};}
  };
  ctx.confirm = () => true;
  vm.runInContext("showToast=()=>{}",ctx);
  await vm.runInContext('renderAdminHome(panel)',ctx);
  await archive.onclick();
  assert.equal(archived.status,'Archived');
  assert.equal(archived.baseSalary,10);
  schoolDb.ref = queryRoles;
  teacherRows.querySelectorAll = () => [];
  staffRoles = {one:{displayName:'Example',role:'teacher',loginEmail:'one@example.test'}};
  vm.runInContext("state.school.staff={a:{name:'Example',roleTitle:'Teacher',status:'Archived'},b:{name:'Example',roleTitle:'Teacher',status:'Active'}};state.school.timetable={Nursery:{Mon:{P1:{subject:'Archived math',teacher:'Example',teacherId:'a'},P2:{subject:'Ambiguous',teacher:'Example'}}}}",ctx);
  await vm.runInContext('renderAdminHome(panel)',ctx);
  assert.match(teacherRows.innerHTML,/No uniquely matched login/);
  assert.doesNotMatch(teacherRows.innerHTML,/Subjects: Archived math|Subjects: Ambiguous/);
  vm.runInContext('state.school.staff={}',ctx);
  staffRoles = null;
  await vm.runInContext('renderAdminHome(panel)',ctx);
  assert.match(teacherRows.innerHTML,/Login accounts are unavailable/);
  staffRoles = {};
  await vm.runInContext('renderAdminHome(panel)',ctx);
  assert.match(teacherRows.innerHTML,/No teachers added yet/);
  let savedChanges;
  vm.runInContext("showToast=()=>{}",ctx);
  schoolDb.ref = () => ({update:async values=>{savedChanges={...values}}});
  const originalQuery = document.querySelectorAll;
  document.querySelectorAll = () => [
    {value:'old',dataset:{ctCls:'1st',original:'old'}},
    {value:'new',dataset:{ctCls:'2nd',original:'old'}},
    {value:'',dataset:{ctCls:'3rd',original:'old'}}
  ];
  await ids.get('formClassTeachers').events.submit({preventDefault(){}});
  assert.deepEqual(savedChanges,{'2nd':'new','3rd':null});
  document.querySelectorAll = originalQuery;
  const account = {schoolId:'TEST-01', role:'teacher', displayName:'Sample', loginEmail:'teacher.test01.sample@edupulse.app'};
  const switchButton = {dataset:{staffUid:'staff'},disabled:false};
  const list = {isConnected:true, querySelectorAll:()=>[switchButton]};
  let changedRole;
  schoolDb.ref = path => path === 'user_roles' ? {
    orderByChild(){return this;}, equalTo(){return this;},
    async once(){return {val:()=>({staff:account}),child:()=>({val:()=>account})};}
  } : {once:async()=>({val:()=>false}),child:field=>({set:async value=>{changedRole={path,field,value};}})};
  ctx.staffPanel = {querySelector:()=>list};
  vm.runInContext("state.schoolId='TEST-01';",ctx);
  await vm.runInContext("renderAdminLoginsModule(staffPanel,'')",ctx);
  assert.match(list.innerHTML,/teacher.test01.sample@edupulse.app/);
  ctx.confirm = () => false;
  await switchButton.onclick();
  assert.equal(changedRole,undefined);
  ctx.confirm = () => true;
  await switchButton.onclick();
  assert.deepEqual(changedRole,{path:'user_roles/staff',field:'role',value:'accountant'});
  schoolDb.ref = originalRef;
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
  await ids.get('formLogin').events.submit({preventDefault(){}});
  assert.deepEqual(attempt,['teacher.test01.original@edupulse.app','123456']);
  // Exact named and legacy administrator logins must remain supported.
  for (const email of ['admin.test01.named@edupulse.app','admin.test01@edupulse.app']) {
   ids.get('loginTeacherName').value=email;
   await ids.get('formLogin').events.submit({preventDefault(){}});
   assert.deepEqual(attempt,[email,'123456']);
  }
  // A mistyped or foreign school email must never be silently rewritten.
  for (const email of ['admin.other01.named@edupulse.app','admin.test01.named@example.test']) {
   attempt=undefined;
   ids.get('loginTeacherName').value=email;
   await ids.get('formLogin').events.submit({preventDefault(){}});
   assert.equal(attempt,undefined);
   assert.match(ids.get('loginError').textContent,/assigned login email/);
  }
  ids.get('loginTeacherName').value='admin.test01.named@edupulse.app';
  for (const [code,message] of [['auth/network-request-failed',/internet connection/],['auth/too-many-requests',/Too many sign-in attempts/]]) {
   loginErrorCode=code;
   await ids.get('formLogin').events.submit({preventDefault(){}});
   assert.match(ids.get('loginError').textContent,message);
  }
  loginErrorCode=undefined;
  assert(ids.get('stuClass').innerHTML.includes('Nursery'));assert(ids.get('stuClass').innerHTML.includes('8th'));
  fixture.set('user_roles/test',{schoolId:'TEST-01',role:'parent'});await authChange({uid:'test'});
  assert.equal(signOuts,1);
  fixture.set('user_roles/test',{schoolId:'TEST-01',role:'teacher'});
  fixture.set('schools_platform_v1/schools/TEST-01/status','Paused');
  await authChange({uid:'test'});assert.equal(signOuts,2);assert.match(ids.get('loginError').textContent,/paused/);
  const controls = ['dCls','dDt','dCw','dHw','dSub','formDiary','submitDiary'];
  for (const id of controls) ids.set(id,make());
  document.querySelector = () => ids.get('submitDiary');
  ctx.testPanel = { querySelectorAll(){return [];} };
  vm.runInContext("state.user={uid:'teacher'}; state.schoolId='TEST-01'; state.role='teacher'; renderDiary(testPanel)",ctx);
  ids.get('dCw').value = 'Subtract fractions'; ids.get('dCw').oninput();
  vm.runInContext("renderDiary(testPanel)",ctx);
  assert.equal(ids.get('dCw').value,'Subtract fractions');
  vm.runInContext('diaryDrafts.clear(); renderDiary(testPanel)',ctx);
  assert.equal(ids.get('dCw').value,'Subtract fractions');
  // Drafts must survive age, logout and an unrelated user/school session.
  for(const [key,value] of localDrafts){if(key.startsWith('edupulse-academic-draft-v1:')){const rec=JSON.parse(value);rec.savedAt=Date.now()-30*86400000;localDrafts.set(key,JSON.stringify(rec));}}
  vm.runInContext('diaryDrafts.clear(); renderDiary(testPanel)',ctx);
  assert.equal(ids.get('dCw').value,'Subtract fractions');
  await authChange(null);
  vm.runInContext("state.user={uid:'other'}; state.schoolId='TEST-01'; state.role='teacher'; renderDiary(testPanel)",ctx);
  assert.equal(ids.get('dCw').value,'');
  vm.runInContext("state.user={uid:'teacher'}; state.schoolId='OTHER'; renderDiary(testPanel)",ctx);
  assert.equal(ids.get('dCw').value,'');
  vm.runInContext("state.schoolId='TEST-01'; diaryDrafts.clear(); renderDiary(testPanel)",ctx);
  assert.equal(ids.get('dCw').value,'Subtract fractions');
  vm.runInContext("state.diaryClass='8th'; renderDiary(testPanel)",ctx);
  assert.equal(ids.get('dCw').value,'');
  vm.runInContext('renderApp=()=>{};',ctx);
  fixture.set('schools_platform_v1/schools/TEST-01/status','Active');
  fixture.set('schools_platform_v1/schools/TEST-01/licenseExpiresAt',Date.now()-1000);
  await authChange({uid:'test'});
  assert.match(ids.get('loginError').textContent,/license has expired/);
  fixture.delete('schools_platform_v1/schools/TEST-01/licenseExpiresAt');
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
  assert.equal(vm.runInContext('licenseDays(365)',ctx),365);
  fixture.set('.info/serverTimeOffset',86400000);
  await vm.runInContext('licenseNow()',ctx);
  assert.match(vm.runInContext('licenseLabel({licenseExpiresAt:Date.now()+3600000})',ctx),/^Expired/);
  fixture.delete('.info/serverTimeOffset');
  await vm.runInContext('licenseNow()',ctx);
  for(const n of [0,366,1.5])assert.throws(()=>vm.runInContext('licenseDays('+n+')',ctx),/validity/);
  await authChange({uid:'test'});assert.equal(signOuts,1);assert.match(ids.get('loginErrorBox').textContent,/Access denied/);
  ctx.URL=URL;
  vm.runInContext(`state.user=auth.currentUser={uid:'founder',getIdToken:async()=>'fixture'};
    state.schools={A:{students:{s1:{},s2:{}}}};
    state.userRoles={a:{schoolId:'A',role:'parent',studentId:'s1',loginEmail:'a@example.test'},
                     b:{schoolId:'A',role:'parent',studentId:'s2',loginEmail:'b@example.test'}};`,ctx);
  const same=vm.runInContext('founderSession()',ctx);
  const check=vm.runInContext('currentSlipPins',ctx);
  const pins={a:'111111',b:'222222'};
  let current={...pins}, versions={}, reads=0, changeAfterFirst=null, verified=0;
  ctx.fetch=async (url,options)=>{
    assert.equal(options.cache,'no-store'); assert.equal(options.redirect,'error');
    if (typeof url !== 'string') {
      assert.match(url.pathname,/credential_reset_versions\/A\.json$/);
      reads++;
      return {ok:true,json:async()=>structuredClone(reads===2 && changeAfterFirst ? changeAfterFirst : versions)};
    }
    const {email,password}=JSON.parse(options.body), uid=email.split('@')[0];
    verified++;
    return current[uid]===password ? {ok:true,status:200,json:async()=>({localId:uid})} :
      {ok:false,status:400,json:async()=>({error:{message:'INVALID_LOGIN_CREDENTIALS'}})};
  };
  const verify=async()=>{reads=0;return {...await check('A',pins,same)}};
  assert.deepEqual(await verify(),pins);
  current.a='333333'; assert.deepEqual(await verify(),{b:pins.b});
  reads=0;
  assert.deepEqual({...await check('A',{a:['111111','333333','333333'],b:pins.b},same)},{a:'333333',b:pins.b});
  reads=0;
  const attemptsBefore=verified;
  assert.deepEqual({...await check('A',{a:['111111','111111','111111']},same)},{});
  assert.equal(verified-attemptsBefore,1);
  current={...pins}; versions={a:{operation:'operation 1',phase:'pending'}};
  assert.deepEqual(await verify(),{b:pins.b});
  versions.a.phase='settled'; assert.deepEqual(await verify(),pins);
  changeAfterFirst={a:{operation:'operation 2',phase:'settled'}};
  assert.deepEqual(await verify(),{b:pins.b});
  assert(verified>0);
  let started,finish;
  const waiting=new Promise(resolve=>{started=resolve;});
  ctx.fetch=async()=>{started();await new Promise(resolve=>{finish=resolve;});return {ok:true,json:async()=>({})};};
  const late=check('A',pins,same);
  await waiting; vm.runInContext('state.credentialSession++',ctx); finish();
  assert.deepEqual({...await late},{});
  ctx.fetch=async()=>({ok:false});
  await assert.rejects(check('A',pins,vm.runInContext('founderSession()',ctx)));

 }
 console.log(file+': startup and sign-in handlers passed');
}
(async()=>{await test('app/src/main/assets/index.html',true); await test('founder/web/index.html',false); await test('app/src/main/assets/index.html',true,true);})().catch(e=>{console.error(e);process.exitCode=1});

// A session change while staging must stop issuance before the Auth request.
assert.match(fs.readFileSync(require('node:path').join(__dirname,'../founder/web/index.html'),'utf8'), /const ticket = await vault\.stageParent\(key, generated, sameSession\);\s*if \(!sameSession\(\)\) break;\s*const passcode = ticket\.pin;/);

// The recovery error must survive the School UI boundary.
assert.match(fs.readFileSync(require('node:path').join(__dirname,'../app/src/main/assets/school-accounts.js'),'utf8'), /code:'school\/setup-unconfirmed'/);
assert.match(fs.readFileSync(require('node:path').join(__dirname,'../app/src/main/assets/index.html'),'utf8'), /error\?\.code === 'school\/setup-unconfirmed' \? error\.message/);

// Fresh Founder-created schools must use canonical integer-paise accounting, not legacy totals.
{
  const founderHtml=fs.readFileSync(require('node:path').join(__dirname,'../founder/web/index.html'),'utf8');
  const initializer=founderHtml.match(/runTransaction\(schoolRef, current => current === null && sameSession\(\) \? \{([\s\S]*?)\} : undefined\)/);
  assert.ok(initializer,'Founder school creation transaction not found');
  assert.match(initializer[1],/\bmoneySchemaVersion:\s*2\b/,'New schools must initialize the integer-paise schema');
  assert.match(initializer[1],/\bteacherRosterEnabled:\s*true\b/,'New schools must initialize restricted roster privacy');
  assert.match(initializer[1],/\binstallationEnforced:\s*true\b/,'New schools must enforce approved devices');
  assert.match(initializer[1],/\binstallationEnrollmentOpen:\s*true\b/,'New schools must permit initial device requests');
}

 // Classic scripts share global lexical bindings in the Android WebView.
 {
   const root=require('node:path').join(__dirname,'../founder/web');
   const html=fs.readFileSync(require('node:path').join(root,'index.html'),'utf8');
   const preview=fs.readFileSync(require('node:path').join(root,'migration-preview.js'),'utf8');
   const bindings=source=>new Set([...source.matchAll(/^\s{0,4}(?:const|let|class)\s+([A-Za-z_$][\w$]*)\s*(?:=|\{)/gm)].map(m=>m[1]));
   const imported=bindings(preview);
   assert.ok(imported.has('ROSTER_FIELDS'),'Expected migration helper binding');
   assert.ok(!bindings(html).has('ROSTER_FIELDS'),'Founder inline script must not redeclare migration global');
   assert.ok(bindings(html).has('PROFILE_ROSTER_FIELDS'),'Missing unique profile projection binding');
 }

{
  const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
  const school=fs.readFileSync(path.join(__dirname,'../app/src/main/assets/index.html'),'utf8');
  const founder=fs.readFileSync(path.join(__dirname,'../founder/web/index.html'),'utf8');
  const native=fs.readFileSync(path.join(__dirname,'../app/src/main/java/com/monotheistmw/edupulse/MainActivity.java'),'utf8');
  for(const source of [school,founder]){assert.match(source,/scroll-padding-block:1rem/);assert.match(source,/button:focus-visible/);}
  assert.match(school,/entries\.length>6\|\|entries\.some/);
  assert.match(school,/modal\.classList\.contains\('hidden'\).*body\?\.textContent/);
  assert.match(school,/state\.parentProfileState='error'/);
  assert.match(native,/WindowInsets\.Type\.ime\(\)/);
  assert.match(native,/MediaStore\.Downloads\.IS_PENDING, 1/);
  assert.match(native,/MediaStore\.Downloads\.IS_PENDING, 0/);
  console.log('UI source guardrails passed');
}

async function checkPendingReceipt() {
  const source = fs.readFileSync(require('node:path').join(__dirname,'../app/src/main/assets/index.html'),'utf8');
  const state = {schoolId:'TEST',role:'admin'};
  const payment = {_key:'p',type:'PAYMENT',receiptNo:'A',amountPaise:100};
  let hidden = false;
  const context = {
    state, URL, auth:{currentUser:{uid:'fixture',getIdToken:async()=> 'fixture'}},
    firebaseConfig:{databaseURL:'https://example.invalid/'},
    document:{getElementById:()=>({classList:{
      add:()=>{hidden=true},remove:()=>{},contains:()=>hidden
    }})},
    fetch:async()=>({ok:true,json:async()=>({p:payment})})
  };
  const start = source.indexOf('let documentRevision =');
  const close = source.slice(start,source.indexOf('\n    }',start)+6);
  vm.runInNewContext(close+'\n'+source.slice(source.indexOf('function receiptIsVoided('),
    source.indexOf('async function confirmOpenReceipt(')),context);
  const verify = () => context.confirmPaymentReceipt('s',payment,{isConnected:true});
  assert.equal(await verify(),true);
  const pending = verify();
  context.closeModal('modalDoc');
  hidden = false;
  assert.equal(await pending,false,'Closing and reopening must cancel the previous receipt request');
  const changedRole = verify();
  state.role = 'parent';
  assert.equal(await changedRole,false);
}
require('node:test')('Cancel pending receipt checks on close or role change',checkPendingReceipt);
