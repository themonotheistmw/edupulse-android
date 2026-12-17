// node --test tools/packaged-3215.cjs with EDUPULSE_APK_DIR set to the paired build folder.
// For the corrected source instead, set EDUPULSE_3215_SOURCE to its checkout root.
// The two applications ship the same School workspace. Run its actual inline code with
// fixture-only Firebase, DOM and device adapters. Never connect to a live backend.
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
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
    const path=resolve(process.env.EDUPULSE_APK_DIR||'.','EduPulse-'+edition+'-3.2.15.apk');
    assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),expected[edition]);
    html=execFileSync('unzip',['-p',path,asset],{encoding:'utf8',maxBuffer:4194304});
  }
  const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .map(m=>m[1]).filter(s=>s.trim()).map(s=>new vm.Script(s,{filename:edition+'/'+asset}));
  return {scripts,asset,html,founderLogin};
}

function setup({scripts,asset,html,founderLogin}){
  const ids=new Map(),events=[],writes=[],images=[],prints=[],copies=[],drawn=[],requests=[];
  function element(){
    const classes=new Set();
    return {events:{},dataset:{},value:'',style:{},isConnected:true,focus(){},setSelectionRange(){},
      setAttribute(){},replaceChildren(){},querySelectorAll(){return [];},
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
  const auth={currentUser:{uid:'fixture',getIdToken:async()=>'fixture-only'},onAuthStateChanged(){}};
  const firebase={apps:[],initializeApp:()=>({}),auth:()=>auth,database:()=>({ref:path=>({
    on(){},off(){},set:async data=>{writes.push({path,data});}
  })})};
  const navigator={geolocation:{getCurrentPosition:(ok,fail,options)=>requests.push({ok,fail,options})},
    clipboard:{writeText:async s=>{copies.push(s);}}};
  const AndroidBridge={printPage:title=>prints.push(title),shareImageToWhatsApp:(...args)=>images.push(args)};
  const ctx=vm.createContext({document,URL,URLSearchParams,clearTimeout,setTimeout,tailwind:{},navigator,
    location:{protocol:'https:',origin:'https://example.invalid',pathname:'/'+asset,search:'?school=FIXTURE'},
    localStorage:{getItem(){return null;},setItem(){},removeItem(){},length:0},firebase,AndroidBridge,
    confirm:()=>true,fetch:async()=>{throw Error('No network');},console});
  ctx.window=ctx;
  for(const script of scripts)script.runInContext(ctx);
  ctx.showToast=(msg,type)=>events.push({msg,type});
  const state=vm.runInContext('state',ctx);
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
