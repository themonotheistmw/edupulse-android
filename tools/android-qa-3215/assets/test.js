(async()=>{
 const $=s=>document.getElementById(s),wait=ms=>new Promise(r=>setTimeout(r,ms)),check=(cond,m)=>{if(!cond)throw Error(m)};
 const founder=location.pathname.includes('Founder'),name=founder?'Founder':'School';
 const submit=id=>$(id).dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
 const width=()=>document.documentElement.scrollWidth-innerWidth;
 try{
  await wait(700);
  check(!$('loginScreen').classList.contains('hidden'),'login hidden');
  Lab.note(name+' viewport='+innerWidth+' overflow='+width());
  if(founder){
   $('founderEmail').value='owner@example.invalid';$('founderPassword').value='synthetic';submit('formFounderLogin');await wait(550);
   check(state.user?.uid==='fixture'&&$('mainContent').innerText.includes('Isolated School'),'owner home');
   check($('mainContent').innerText.includes('1500'),'owner student count');
   await sim.auth.signOut();check($('appShell').classList.contains('hidden'),'owner logout');
  }else{
   $('loginSchoolCode').focus();Lab.focus();await wait(1200);Lab.hide();await wait(400);
   for(const role of ['admin','teacher','accountant','parent']){
    document.querySelector('[data-login-role="'+role+'"]').click();
    $('loginSchoolCode').value='FIXTURE';$('loginTeacherName').value='Example';$('loginAdmNo').value='Q1';$('loginPasscode').value='123456';
    submit('formLogin');await wait(450);
    check(state.role===role&&!$('appShell').classList.contains('hidden')&&$('loginError').classList.contains('hidden')&&$('mainContent').innerText.length>10,role+' home '+$('loginError').innerText);
    Lab.note(role+' OK overflow='+width());
    if(role==='admin'){
     const start=performance.now();state.activeTab='students';renderApp();await wait(200);
     check(document.querySelectorAll('[data-edit-stu]').length===50,'page length');
     $('stuNext').click();check(state.stuPage===1,'pagination');
     Lab.note('Roster 1500 page 2 ms='+Math.round(performance.now()-start)+' overflow='+width());
    }
    if(role==='teacher'){
     sim.emit('.info/connected',false);
     for(const v of ['Morning','Afternoon']){
      $('attMeeting').value=v;$('attMeeting').dispatchEvent(new Event('change'));
      $('btnAllP').click();$('btnSaveAtt').click();await wait(130);
     }
     state.activeTab='diary';renderApp();
     for(const id of ['dCw','dHw']){$(id).value='Read page 12';$(id).dispatchEvent(new Event('input'))}
     submit('formDiary');await wait(200);
     check(countAcademicDrafts('fixture','FIXTURE')===3&&!sim.batches.length&&!sim.diaries.length,'queue '+countAcademicDrafts('fixture','FIXTURE'));
     sim.emit('.info/connected',true);await wait(350);
     check(sim.batches.length===2&&sim.diaries.length===1&&countAcademicDrafts('fixture','FIXTURE')===0,'reconnect');
     check(sim.batches.every(b=>Object.keys(b).filter(k=>k.startsWith('attendanceByStudent/')).length===50),'register count');
     Lab.note('Both registers and diary OK');
     let png=false;
     window.AndroidBridge={shareImageToWhatsApp:(n,b,c)=>{png=b.startsWith('iVBORw0KGgo')&&c.includes('Isolated School')}};
     shareDiaryPng(sim.diaries);
     Lab.note('PNG prepared='+png);
     delete window.AndroidBridge;
    }
    if(role==='parent')check(Object.keys(state.school.students).length===1,'parent scope');
    await sim.auth.signOut();check($('appShell').classList.contains('hidden'),role+' logout');
   }
  }
  Lab.done(name+' PASS');
 }catch(e){Lab.done(name+' FAIL '+e.message+' '+String(e.stack).slice(0,110))}
})();
