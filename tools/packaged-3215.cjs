// node --test tools/packaged-3215.cjs with EDUPULSE_APK_DIR set to the paired build folder.
// For the corrected source instead, set EDUPULSE_3215_SOURCE to its checkout root.
// The two applications ship the same School workspace. Run its actual inline code with
// fixture-only Firebase, DOM and device adapters. Never connect to a live backend.
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync,existsSync}=require('node:fs');
const {resolve}=require('node:path');
const {execFileSync}=require('node:child_process');
const vm=require('node:vm');

const expected={
  School:'3f952780288c880499ce63ae011cfed38082910f1eb6253a0e525e353bdcc3e5',
  Founder:'6412db586ffde176b990512e3db281e4cddb140cad8fbdda5694818859b0fd93'
};
function load(edition,founderLogin=false){
  const asset=edition==='Founder'&&!founderLogin?'assets/workspace/index.html':'assets/index.html';
  const root=process.env.EDUPULSE_3215_SOURCE;
  let html;
  if(root){
    const bytes=readFileSync(resolve(root,founderLogin?'founder/web/index.html':'app/src/main/assets/index.html'));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),founderLogin?
      'b73787238f130999a334e77ba2bd6bc28aae21cf55faee09b79abbfd09e9bd8f':'d79b252b691c5962363564794f891c8dfc0d3425edbb321395b86bbcf4db4ae8');
    html=bytes.toString('utf8');
  }else{
    const folder=process.env.EDUPULSE_APK_DIR||'.';
    const name='EduPulse-'+edition+'-3.2.15';
    const labelled=resolve(folder,name+'-build49630168748.apk');
    const path=existsSync(labelled)?labelled:resolve(folder,name+'.apk');
    assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),expected[edition]);
    html=execFileSync('unzip',['-p',path,asset],{encoding:'utf8',maxBuffer:4194304});
  }
  const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .map(m=>m[1]).filter(s=>s.trim()).map(s=>new vm.Script(s,{filename:edition+'/'+asset}));
  return {scripts,asset,html,founderLogin};
}

function setup({scripts,asset,html,founderLogin},session){
  const ids=new Map(),events=[],writes=[],images=[],prints=[],copies=[],drawn=[],requests=[];
  function element(){
    const classes=new Set();
    return {events:{},dataset:{},value:'',style:{},isConnected:true,focus(){},setSelectionRange(){},
      setAttribute(){},appendChild(){},querySelector(key){return key==='#btnSaveAtt'?id('btnSaveAtt'):null;},replaceChildren(){},querySelectorAll(){return [];},
      insertAdjacentHTML(where,html){this.innerHTML+=html;},
      classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle(key,force){
        const show=force===undefined?!classes.has(key):Boolean(force);
        if(show)classes.add(key);else classes.delete(key);
        return show;
      }},
      addEventListener(kind,f){this.events[kind]=f;}};
  }
  function id(key){if(!ids.has(key))ids.set(key,element());return ids.get(key);}
  const roles=[...html.matchAll(/<button\b[^>]*data-login-role="([^"]+)"[^>]*>([^<]+)<\/button>/gi)]
    .map(([,loginRole,text])=>Object.assign(element(),{dataset:{loginRole},textContent:text.trim()}));
  let item=null;
  const document={documentElement:element(),getElementById:id,querySelectorAll:s=>s==='.login-role-pill'?roles:[],
    querySelector:key=>key==='#docBody [data-payment-key]'?item:null,
    createElement:element};
  const painter={fillRect(){},strokeRect(){},createLinearGradient:()=>({addColorStop(){}}),
    measureText:s=>({width:s.length*12}),fillText:(s,x,y)=>drawn.push([s,x,y])};
  Object.assign(id('diaryCanvas'),{getContext:()=>painter,toDataURL:()=>'data:image/png;base64,Zml4dHVyZQ=='});
  const auth={currentUser:{uid:'fixture',getIdToken:async()=>'fixture-only'},onAuthStateChanged(cb){if(session)session.observe=cb;}};
  const firebase={apps:[],initializeApp:()=>({}),auth:()=>auth,database:()=>({ref:path=>session?session.ref(path):({
    on(){},off(){},set:async data=>{writes.push({path,data});}
  })})};
  if(session)firebase.database.ServerValue={TIMESTAMP:{'.sv':'timestamp'}};
  const navigator={geolocation:{getCurrentPosition:(ok,fail,options)=>requests.push({ok,fail,options})},
    clipboard:{writeText:async s=>{copies.push(s);}}};
  const AndroidBridge={printPage:title=>prints.push(title),shareImageToWhatsApp:(...args)=>images.push(args)};
  const ctx=vm.createContext({document,AbortController,URL,URLSearchParams,clearTimeout,setTimeout,tailwind:{},navigator,
    location:{protocol:'https:',origin:'https://example.invalid',pathname:'/'+asset,search:'?school=FIXTURE'},
    localStorage:{getItem(){return null;},setItem(){},removeItem(){},length:0},firebase,AndroidBridge,
    confirm:()=>true,fetch:async()=>{throw Error('No network');},console});
  ctx.window=ctx;
  for(const script of scripts)script.runInContext(ctx);
  ctx.showToast=(msg,type)=>events.push({msg,type});
  const state=vm.runInContext('state',ctx);
  if(session)return {id,roles,auth,writes,state,events,ctx};
  if(founderLogin)return {id,auth,writes};
  Object.assign(state,{schoolId:'FIXTURE',displayName:'Sample Teacher',role:'teacher',connected:true,
    user:auth.currentUser,teacherSubView:'gps',diaryClass:'5th',diaryDate:'2026-12-16',
    stuClass:'ALL',stuSearch:'',stuPage:0});
  state.school.name='Fixture School';
  const main=element();
  const click=name=>id(name).events.click();
  function punch(){ctx.renderTeacherHome(main);click('btnGpsPunch');}
  function receipt(){
    state.role='admin';
    state.lastDocTitle='Fixture receipt';
    state.lastDocText='Fixture receipt text';
    Object.assign(id('docBody'),{textContent:'Fixture receipt text',innerHTML:'<div>Fixture receipt text</div>'});
    item={isConnected:true,hasAttribute:()=>true,dataset:{paymentKey:'p',paymentStudent:'student',
      paymentAmount:'17525',paymentDate:'2026-12-16',paymentReceipt:'R-1'}};
    const rows={p:{type:'PAYMENT',amountPaise:17525,paidDate:'2026-12-16',receiptNo:'R-1'}};
    ctx.fetch=async (url,opts)=>{
      if(url.pathname!=='/schools_platform_v1/schools/FIXTURE/payments/student.json' ||
          opts.cache!=='no-store' || opts.redirect!=='error' || opts.referrerPolicy!=='no-referrer')
        throw Error('Unexpected request');
      return {ok:true,json:async()=>rows};
    };
    return {rows,item};
  }
  return {id,auth,roles,main,ctx,navigator,state,events,writes,requests,drawn,copies,images,prints,punch,receipt,click};
}

for(const edition of Object.keys(expected)){
  const bundle=load(edition);
  const mode=process.env.EDUPULSE_3215_SOURCE?'corrected source':'signed APK';
  const check=(title,fn)=>test(mode+' / '+edition+' workspace / '+title,()=>fn(setup(bundle)));
  if(edition==='School'){
    check('all four role buttons switch the required ID field and route the intended login',
      async({id,roles,auth,writes})=>{
        const expectedLabels={admin:'Admin',teacher:'Teacher',accountant:'Accounts',parent:'Parent / Student'};
        assert.equal(roles.length,4);
        assert.deepEqual(Object.fromEntries(roles.map(r=>[r.dataset.loginRole,r.textContent])),expectedLabels);
        const calls=[];
        auth.signInWithEmailAndPassword=async(email,pin)=>{ calls.push([email,pin]); };
        id('loginSchoolCode').value='QA-3215';
        id('loginPasscode').value='fixture-only';
        const submit=()=>id('formLogin').events.submit({preventDefault(){}});
        for(const role of ['admin','teacher','accountant','parent','admin']){
          if(calls.length)roles.find(r=>r.dataset.loginRole===role).events.click();
          const parent=role==='parent';
          assert.equal(id('loginTeacherGroup').classList.contains('hidden'),parent);
          assert.equal(id('loginAdmGroup').classList.contains('hidden'),!parent);
          assert.equal(id('loginTeacherName').required,!parent);
          assert.equal(id('loginAdmNo').required,parent);
          if(!parent)assert.equal(id('loginStaffNameLabel').textContent,
            {admin:'Administrator Name',teacher:'Teacher Name',accountant:'Accountant Name'}[role]);
          const active=id(parent?'loginAdmNo':'loginTeacherName');
          const initial=calls.length;
          active.value='';
          await submit();
          assert.equal(calls.length,initial);
          assert.equal(id('loginError').classList.contains('hidden'),false);
          active.value=parent?'QA-040':'Fixture Name';
          await submit();
          assert.equal(calls.length,initial+1);
          assert.deepEqual(calls.at(-1),[role+'.qa3215.'+(parent?'qa040':'fixturename')+'@edupulse.app','fixture-only']);
          assert.equal(id('btnSignIn').disabled,false);
        }
        assert.deepEqual(writes,[]);
      });
    check('offline sign-in is recoverable without submitting to production',async({id,auth,writes})=>{
      id('loginSchoolCode').value='QA-3215';
      id('loginTeacherName').value='Fixture';
      id('loginPasscode').value='fixture-only';
      let attempts=0;
      auth.signInWithEmailAndPassword=async()=>{
        attempts++;
        assert.equal(id('btnSignIn').disabled,true);
        throw Object.assign(Error('fixture failure'),{code:'auth/network-request-failed'});
      };
      await id('formLogin').events.submit({preventDefault(){}});
      assert.equal(attempts,1);
      assert.match(id('loginError').textContent,/check your internet connection and retry/i);
      assert.equal(id('loginError').classList.contains('hidden'),false);
      assert.equal(id('btnSignIn').disabled,false);
      assert.deepEqual(writes,[]);
    });
  }
  const location={coords:{latitude:1.125678,longitude:2.345678,accuracy:8.2}};
  check('check-in requires a connected teacher and consent',({state,ctx,punch,requests,writes})=>{
    state.role='parent';punch();
    state.role='teacher';state.connected=false;punch();
    state.connected=true;ctx.confirm=()=>false;punch();
    assert.equal(requests.length,0);assert.equal(writes.length,0);
  });
  check('permission denial, location unavailable and timeout leave no record',({punch,requests,writes,events,id})=>{
    for(const [i,message] of [/denied/i,/unavailable/i,/timed out/i].entries()){
      punch();requests[i].fail({code:i+1});
      assert.match(events.at(-1).msg,message);assert.equal(id('syncLabel').textContent,'Live');
    }
    assert.equal(writes.length,0);
  });
  check('late coordinates discarded on account or school switch',async({state,punch,requests,writes})=>{
    punch();state.user={uid:'other'};await requests[0].ok(location);
    punch();state.schoolId='DIFFERENT';await requests[1].ok(location);
    assert.equal(writes.length,0);
  });
  check('teacher update uses the same daily key and fresh location',async({punch,requests,writes})=>{
    for(let n=0;n<2;n++){
      punch();assert.equal(requests[n].options.maximumAge,0);assert.equal(requests[n].options.enableHighAccuracy,true);
      await requests[n].ok(location);
    }
    assert.equal(writes.length,2);
    assert.equal(writes[0].path,writes[1].path);
    assert.equal(writes[0].path,'schools_platform_v1/schools/FIXTURE/staffCheckins/sc_'+writes[0].data.date+'_fixture');
    assert.equal(writes[0].data.location,'GPS 1.12568, 2.34568 (±8m)');
  });
  const lesson={subject:'Science',classwork:'Plants',homework:'Draw roots'};
  check('diary includes school, class, date and distinct assignment labels',({ctx,drawn,images})=>{
    ctx.shareDiaryPng([lesson]);
    for(const text of ['FIXTURE SCHOOL','SCIENCE','Classwork:','Plants','Homework:','Draw roots'])
      assert.ok(drawn.some(([s])=>s===text),text);
    assert.equal(images.length,1);
    assert.deepEqual(images[0],['Diary_9x16_Class_5th_2026-12-16.png','Zml4dHVyZQ==',
      '*Fixture School* — Class 5th Classwork & Homework (2026-12-16)']);
  });
  check('seven subjects or one long assignment retain the complete text',({ctx,images,copies})=>{
    const lessons=Array.from({length:7},(_,i)=>({...lesson,subject:'Subject '+i,homework:'Homework '+i}));
    ctx.shareDiaryPng(lessons);
    for(const row of lessons)assert.ok(copies[0].includes(row.subject+'\nClasswork: Plants\nHomework: '+row.homework));
    const long='Complete all questions. '.repeat(50)+'END';
    ctx.shareDiaryPng([{...lesson,homework:long}]);assert.ok(copies[1].endsWith(long));
    assert.equal(images.length,0);
  });
  check('missing canvas falls back to text and empty diary stays private',({ctx,id,images,copies,events})=>{
    id('diaryCanvas').getContext=()=>null;
    ctx.shareDiaryPng([]);assert.equal(copies.length,0);assert.match(events.at(-1).msg,/at least one/i);
    ctx.shareDiaryPng([lesson]);assert.ok(copies[0].endsWith('Homework: Draw roots'));assert.equal(images.length,0);
  });
  check('print and copy use a freshly confirmed receipt',async({receipt,click,prints,copies})=>{
    receipt();await click('btnPrintDoc');await click('btnCopyDoc');
    assert.deepEqual(prints,['Fixture receipt']);assert.deepEqual(copies,['Fixture receipt text']);
  });
  check('reversal by ID or number, changed amount or date and offline all block output',
    async({receipt,ctx,click,prints,copies,events})=>{
      const {rows}=receipt();
      for(const entry of [{type:'REVERSAL',originalId:'p'},{type:'REVERSAL',receiptNo:'REV-R-1'}]){
        rows.rev=entry;await click('btnPrintDoc');await click('btnCopyDoc');
      }
      delete rows.rev;
      rows.p.amountPaise++;await click('btnPrintDoc');await click('btnCopyDoc');
      rows.p.amountPaise--;rows.p.paidDate='2026-12-15';await click('btnPrintDoc');await click('btnCopyDoc');
      ctx.fetch=async()=>{throw Error('offline');};await click('btnPrintDoc');await click('btnCopyDoc');
      assert.equal(prints.length+copies.length,0);assert.match(events.at(-1).msg,/internet/i);
    });
  check('receipt cannot be printed or copied after switching the current document',async({receipt,ctx,click,prints,copies})=>{
    receipt();const print=click('btnPrintDoc'),copy=click('btnCopyDoc');
    ctx.closeModal('modalDoc');ctx.openModal('modalDoc');await Promise.all([print,copy]);
    assert.equal(prints.length+copies.length,0);
  });
  check('1,500 students paginate in 50s without gaps and searching resets the page',({ctx,state,main,id})=>{
    state.role='admin';
    state.school.students=Object.fromEntries(Array.from({length:1500},(_,i)=>['key'+i,
      {name:'Student '+i,admNo:'ADM-'+i,className:i%2?'5th':'6th'}]));
    const keys=[];
    ctx.renderStudents(main);
    for(let i=0;i<30;i++){
      if(i)id('stuNext').onclick();
      const page=[...main.innerHTML.matchAll(/data-edit-stu="(key\d+)"/g)].map(m=>m[1]);
      assert.equal(page.length,50);keys.push(...page);
    }
    assert.deepEqual(keys,Object.keys(state.school.students));
    id('inpStuSearch').events.input({target:{value:'ADM-1264'}});
    assert.equal(state.stuPage,0);assert.match(main.innerHTML,/data-edit-stu="key1264"/);
    assert.equal((main.innerHTML.match(/data-edit-stu=/g)||[]).length,1);
    id('selStuClass').events.change({target:{value:'5th'}});
    assert.match(main.innerHTML,/No students found/);
  });
}

test('Founder sign-in submits the intended fields and unlocks after a failed attempt',async()=>{
  const {id,auth,writes}=setup(load('Founder',true));
  id('founderEmail').value='  qa@example.invalid  ';
  id('founderPassword').value='fixture-only';
  const calls=[];
  auth.signInWithEmailAndPassword=async(email,password)=>{
    calls.push([email,password,id('btnLoginSubmit').disabled]);
    throw Error('Fixture unavailable');
  };
  await id('formFounderLogin').events.submit({preventDefault(){}});
  assert.deepEqual(calls,[['qa@example.invalid','fixture-only',true]]);
  assert.equal(id('loginErrorBox').classList.contains('hidden'),false);
  assert.equal(id('btnLoginSubmit').disabled,false);
  assert.deepEqual(writes,[]);
});

// Drive the real form and auth observer together, including access checks and listener cleanup.
// All identities, reads, connection events and server time offsets below are in memory.
const schoolBase='schools_platform_v1/schools/FIXTURE';
const schoolBundle=load('School'),ownerBundle=load('Founder',true);
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function sessionFixture(t,role,patch={}){
  const owner=role==='founder',subscriptions=new Map(),reads=[],attempts=[];
  const profile={role,schoolId:'FIXTURE',displayName:'Example',...(role==='parent'?{studentId:'s1'}:{})};
  const student={name:'Synthetic One',className:'5th',admNo:'QA1'};
  const details={status:'Active',name:'Example School',licenseExpiresAt:null,teacherRosterEnabled:true,
    classTeachers:{'5th':'fixture'},teacherRoster:{s1:student},students:{s1:{...student,feeBalance:20}},academicSession:'2026',moneySchemaVersion:2};
  const data={'.info/connected':true,'.info/serverTimeOffset':0,'user_roles/fixture':profile,
    'founders/fixture':owner,'schools_platform_v1/schools':{FIXTURE:details},
    ...Object.fromEntries(Object.entries(details).map(([k,v])=>[schoolBase+'/'+k,v])),
    [schoolBase+'/students/s1']:details.students.s1,...patch};
  const snap=value=>({val:()=>value??null,exists:()=>value!=null});
  const batches=[],transactions=[],storage=new Map();
  let counter=0;
  const session={
    ref(path){
      return {
        orderByChild(){return this;},equalTo(){return this;},
        child(subpath){return session.ref(path+'/'+subpath);},
        push(){return {key:'sample'+String(++counter).padStart(14,'0')};},
        async update(batch){
          assert.equal(path,schoolBase);
          batches.push(batch);
          for(const [field,value] of Object.entries(batch))data[path+'/'+field]=value;
        },
        async transaction(change){
          assert.ok(path.startsWith(schoolBase+'/diaries/'));
          const next=change(data[path]??null);
          if(next===undefined)return {committed:false};
          transactions.push({path,next});data[path]=next;return {committed:true};
        },
        async once(event){
          assert.equal(event,'value');reads.push(path);
          if(data[path] instanceof Error)throw data[path];
          return snap(await data[path]);
        },
        on(event,cb){
          assert.equal(event,'value');reads.push(path);
          if(!subscriptions.has(path))subscriptions.set(path,new Set());
          subscriptions.get(path).add(cb);cb(snap(data[path]));return cb;
        },
        off(event,cb){
          const set=subscriptions.get(path);
          set?.delete(cb);if(!set?.size)subscriptions.delete(path);
        }
      };
    }
  };
  const view=setup(owner?ownerBundle:schoolBundle,session);
  const {auth,id,roles}=view;
  view.ctx.localStorage={get length(){return storage.size;},key:i=>[...storage.keys()][i],
    getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  auth.signOut=async()=>{auth.currentUser=null;await session.observe(null);};
  await auth.signOut();
  t.after(async()=>{await auth.signOut();assert.equal(subscriptions.size,0);assert.deepEqual(view.writes,[]);});
  const email=owner?'owner@example.invalid':role+'.fixture.'+(role==='parent'?'qa1':'example')+'@edupulse.app';
  auth.signInWithEmailAndPassword=async(address,password)=>{
    attempts.push([address,password]);
    auth.currentUser={uid:'fixture',email:address,getIdToken:async()=>'test-only'};await session.observe(auth.currentUser);
  };
  async function login(){
    if(owner){
      id('founderEmail').value=email;id('founderPassword').value='synthetic';
    }else{
      roles.find(r=>r.dataset.loginRole===role).events.click();
      id('loginSchoolCode').value='FIXTURE';id('loginTeacherName').value='Example';
      id('loginAdmNo').value='QA1';id('loginPasscode').value='synthetic';
    }
    await id(owner?'formFounderLogin':'formLogin').events.submit({preventDefault(){}});
    assert.deepEqual(attempts.at(-1),[email,'synthetic']);
    assert.equal(id(owner?'btnLoginSubmit':'btnSignIn').disabled,false);
  }
  async function emit(path,value){
    assert.ok(subscriptions.has(path),'missing subscription '+path);
    await Promise.all([...subscriptions.get(path)].map(cb=>cb(snap(value))));
  }
  function visible(){
    const err=id(owner?'loginErrorBox':'loginError');
    assert.ok(err.classList.contains('hidden'),err.textContent);
    assert.equal(id('appShell').classList.contains('hidden'),false);
    assert.equal(id('loginScreen').classList.contains('hidden'),true);
    assert.ok(id('mainContent').innerHTML?.length>100);
  }
  function blocked(message){
    const err=id(owner?'loginErrorBox':'loginError');
    assert.equal(err.classList.contains('hidden'),false);
    assert.match(err.textContent,message);assert.equal(id('appShell').classList.contains('hidden'),true);
    assert.equal(id('loginScreen').classList.contains('hidden'),false);assert.equal(subscriptions.size,0);
    assert.equal(view.state.user,null);
  }
  return {...view,observe:session.observe,login,blocked,visible,emit,data,reads,subscriptions,batches,transactions,storage};
}

for(const role of ['admin','teacher','accountant','parent','founder']){
  test('Session / '+role+' opens the role dashboard and releases listeners on logout',async t=>{
    const f=await sessionFixture(t,role);
    await f.login();f.visible();
    assert.equal(f.state.user.uid,'fixture');assert.equal(f.state.connected,true);
    assert.ok(f.subscriptions.size>0);
    if(role==='founder'){
      assert.equal(f.state.selectedSchoolCode,'FIXTURE');
      assert.match(f.id('mainContent').innerHTML,/Example School/);
    }else{
      assert.equal(f.state.role,role);assert.equal(f.state.schoolId,'FIXTURE');
      assert.equal(f.state.activeTab,role==='teacher'?'attendance':'home');
      assert.equal(f.id('headerSchoolName').textContent,'Example School');
      if(role==='teacher'){
        assert.ok(f.reads.includes(schoolBase+'/teacherRoster'));
        assert.ok(!f.reads.some(p=>/\/(students|payments|payroll|ledgerEntries|expenses)(\/|$)/.test(p)));
        assert.equal(f.state.school.students.s1.feeBalance,undefined);
      }
      if(role==='parent'){
        for(const field of ['students','payments','marks','attendanceByStudent']){
          assert.deepEqual(f.reads.filter(p=>p.startsWith(schoolBase+'/'+field)),[schoolBase+'/'+field+'/s1']);
        }
        assert.deepEqual(Object.keys(f.state.school.students),['s1']);
      }
      if(role==='accountant')assert.ok(f.reads.includes(schoolBase+'/payments')&&!f.reads.includes(schoolBase+'/marks'));
    }
    await f.emit('.info/connected',false);assert.equal(f.state.connected,false);
    await f.emit('.info/connected',true);assert.equal(f.state.connected,true);
    await f.auth.signOut();assert.equal(f.state.user,null);
    assert.equal(f.id('appShell').classList.contains('hidden'),true);
    assert.equal(f.subscriptions.size,0);
  });
}

for(const [reason,role,patch,message] of [
  ['missing role','teacher',{'user_roles/fixture':null},/no school role/i],
  ['unlinked parent','parent',{'user_roles/fixture':{role:'parent',schoolId:'FIXTURE'}},/no school role/i],
  ['paused school','admin',{[schoolBase+'/status']:'Paused'},/paused/i],
  ['expired licence by server time','teacher',{[schoolBase+'/licenseExpiresAt']:Date.now()+60000,'.info/serverTimeOffset':120000},/expired/i],
  ['unapproved installation','accountant',{[schoolBase+'/installationEnforced']:true},/approved EduPulse Android installation/i],
  ['non-Founder','founder',{'founders/fixture':false},/access denied/i]
]){
  test('Session / '+reason+' cannot open a dashboard',async t=>{
    const f=await sessionFixture(t,role,patch);
    await f.login();f.blocked(message);assert.equal(f.auth.currentUser,null);
    assert.ok(!f.reads.some(p=>p.endsWith('/students')||p.endsWith('/payments')||p.endsWith('/schools')));
  });
}
test('Session / role removal disconnects the roster and ignores a delayed old-school callback',async t=>{
  const f=await sessionFixture(t,'teacher');
  await f.login();f.visible();
  const [late]=f.subscriptions.get(schoolBase+'/teacherRoster');
  await f.emit('user_roles/fixture',null);
  await flush();
  f.blocked(/access changed/i);
  late({val:()=>({late:{name:'Old school'}})});
  assert.deepEqual(Object.keys(f.state.school.students),[]);
});
test('Session / losing the connection during role verification leaves the form usable for a retry',async t=>{
  const f=await sessionFixture(t,'admin',{'user_roles/fixture':Error('Synthetic reading failure')});
  await f.login();f.blocked(/synthetic reading failure/i);
  f.data['user_roles/fixture']={schoolId:'FIXTURE',role:'admin'};
  await f.login();f.visible();
});
test('Session / signing out while access checks are pending keeps the old account closed',async t=>{
  let release,ready;
  const started=new Promise(resolve=>{ready=resolve;});
  const status={then(resolve){release=resolve;ready();}};
  const f=await sessionFixture(t,'teacher',{[schoolBase+'/status']:status});
  const pending=f.login();
  await started;await f.auth.signOut();release('Active');await pending;
  assert.equal(f.id('appShell').classList.contains('hidden'),true);
  assert.equal(f.state.user,null);assert.equal(f.subscriptions.size,0);
});

async function queueRegisterAndDiary(f){
  await f.login();f.visible();
  await f.emit('.info/connected',false);
  for(const meeting of ['Morning','Afternoon']){
    f.id('attMeeting').onchange({target:{value:meeting}});
    f.id('btnAllP').events.click();
    await f.id('btnSaveAtt').events.click();
  }
  f.state.activeTab='diary';f.ctx.renderApp();
  for(const [key,text] of [['dCw','Read page 4'],['dHw','Draw the diagram']]){
    f.id(key).value=text;f.id(key).oninput();
  }
  await f.id('formDiary').events.submit({preventDefault(){}});
  assert.equal(f.transactions.length+f.batches.length,0);
  assert.equal(f.ctx.countAcademicDrafts('fixture','FIXTURE'),3);
  assert.equal(f.ctx.countAcademicDrafts('another','FIXTURE'),0);
  assert.equal(f.ctx.countAcademicDrafts('fixture','OTHER'),0);
  assert.equal([...f.storage.values()].some(value=>value.includes('synthetic')),false);
}
test('Session / both offline registers and the diary sync once after reconnect',async t=>{
  const f=await sessionFixture(t,'teacher');
  await queueRegisterAndDiary(f);
  await f.emit('.info/connected',true);await flush();
  assert.equal(f.batches.length,2);assert.equal(f.transactions.length,1);
  for(const [i,meeting] of ['Morning','Afternoon'].entries()){
    const target=f.state.attDate+' '+meeting;
    const batch=f.batches[i],receiptKey=Object.keys(batch).find(k=>k.startsWith('academicReceipts/fixture/'));
    assert.equal(batch['attendance/'+target+'/s1'],'P');
    assert.equal(batch['attendanceByStudent/s1/'+target],'P');
    assert.equal(batch[receiptKey].target,target);assert.equal(batch[receiptKey].session,'2026');
    assert.equal(batch['auditLogs/'+receiptKey.split('/').at(-1)].actorUid,'fixture');
  }
  const diary=f.transactions[0].next;
  assert.equal(diary.postedByUid,'fixture');assert.equal(diary.className,'5th');
  assert.equal(diary.classwork,'Read page 4');assert.equal(diary.homework,'Draw the diagram');
  assert.equal(f.ctx.countAcademicDrafts('fixture','FIXTURE'),0);
  await f.emit('.info/connected',false);await f.emit('.info/connected',true);await flush();
  assert.equal(f.batches.length,2);assert.equal(f.transactions.length,1);
});
test('Session / a new academic year prevents offline entries from crossing sessions',async t=>{
  const f=await sessionFixture(t,'teacher');
  await queueRegisterAndDiary(f);
  await f.emit(schoolBase+'/academicSession','2027');
  await f.emit('.info/connected',true);await flush();
  assert.equal(f.ctx.countAcademicDrafts('fixture','FIXTURE'),3);
  assert.equal(f.batches.length+f.transactions.length,0);
});
test('Session / confirmed receipt is not duplicated and conflicting offline work is preserved',async t=>{
  const f=await sessionFixture(t,'teacher');
  await queueRegisterAndDiary(f);
  const queued=[...f.storage.values()].map(s=>JSON.parse(s).value.submission).filter(Boolean);
  for(const item of queued){
    if(item.receipt){
      const saved=JSON.parse(JSON.stringify(item.receipt));
      if(saved.target.endsWith('Afternoon'))saved.edits.s1.after='A';
      f.data[schoolBase+'/academicReceipts/fixture/'+item.id]=saved;
    }else f.data[schoolBase+'/diaries/'+item.id]={...item,homework:'Different submission'};
  }
  await f.emit('.info/connected',true);await flush();
  assert.equal(f.batches.length+f.transactions.length,0);
  assert.equal(f.ctx.countAcademicDrafts('fixture','FIXTURE'),2);
  assert.ok(![...f.storage.keys()].some(k=>k.includes('Morning')));
});

// Exercise the app side of licence negotiation without any key or service access.
async function installationFixture(t,mode){
  const device='synthetic-device',challenge='1'.repeat(64),calls=[];
  const licensePath=schoolBase+'/licensedInstallations/'+device;
  const f=await sessionFixture(t,'teacher',{
    [schoolBase+'/installationEnforced']:mode!=='optional',
    [schoolBase+'/installationEnrollmentOpen']:true,
    [licensePath]:{enabled:true,expiresAt:Date.now()+3600000}
  });
  f.ctx.AndroidBridge.installationPublicKey=()=>'synthetic-public-key';
  f.ctx.AndroidBridge.signInstallationChallenge=value=>value===challenge?'simulated-signature':null;
  f.ctx.fetch=async(url,options)=>{
    const route=new URL(url).pathname;
    const payload=JSON.parse(options.body);
    calls.push({route,payload,method:options.method});
    if(mode==='offline')throw Error('Synthetic service unavailable');
    if(route==='/beginInstallation')return {ok:true,json:async()=>({
      installationId:device,status:['pending','optional'].includes(mode)?'pending':'challenge',challenge
    })};
    if(route!=='/finishInstallation')throw Error('Unexpected service request');
    return {ok:true,json:async()=>({installationId:device,customToken:'synthetic-token'})};
  };
  f.auth.signInWithCustomToken=async token=>{
    if(token!=='synthetic-token')throw Error('Unexpected fixture token');
    const user={...f.auth.currentUser,getIdTokenResult:async()=>({claims:{
      edupulseInstallationId:device,edupulseInstallationSchool:mode==='wrong-school'?'OTHER':'FIXTURE'
    }})};
    f.auth.currentUser=user;await f.observe(user);
    return {user};
  };
  return {...f,calls,licensePath,device,challenge};
}
test('Installation / valid claims open attendance, live revocation signs the user out',async t=>{
  const f=await installationFixture(t,'approved');
  await f.login();f.visible();
  assert.equal(f.state.installationId,f.device);
  assert.deepEqual(f.calls.map(c=>c.route),['/beginInstallation','/finishInstallation']);
  assert.ok(f.calls.every(c=>c.method==='POST'&&c.payload.schoolId==='FIXTURE'&&c.payload.publicKey==='synthetic-public-key'));
  assert.equal(f.calls[1].payload.challenge,f.challenge);assert.equal(f.calls[1].payload.signature,'simulated-signature');
  await f.emit(f.licensePath,{enabled:false,expiresAt:Date.now()+3600000});await flush();
  f.blocked(/not approved|expired/i);
});
for(const [mode,message] of [['pending',/pending Founder approval/i],['wrong-school',/session not confirmed/i],['offline',/service unavailable/i]]){
  test('Installation / required licence blocks '+mode,async t=>{
    const f=await installationFixture(t,mode);await f.login();f.blocked(message);
    assert.equal(f.auth.currentUser,null);assert.ok(!f.reads.includes(schoolBase+'/teacherRoster'));
  });
}
test('Installation / voluntary enrollment preserves existing access while awaiting approval',async t=>{
  const f=await installationFixture(t,'optional');await f.login();f.visible();
  assert.equal(f.state.installationId,null);assert.equal(f.calls.length,1);
  assert.ok(f.events.some(e=>/approval requested/i.test(e.msg)));
});
