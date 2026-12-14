from pathlib import Path
import re
import shutil
s=Path('app/src/main/assets/index.html').read_text()
s=re.sub(r'<script\b[^>]*\bsrc="[^"]*"[^>]*>\s*</script>','',s)
mock="""<script>window.addEventListener('error',e=>{window.fixtureError=e.message});window.tailwind={};window.firebase={apps:[],initializeApp(){return{}},database(){return{}},auth(){return {setPersistence:async()=>{},onAuthStateChanged(fn){fn(null)}}}};firebase.auth.Auth={Persistence:{NONE:"none"}};</script>"""
s=s.replace('<head>','<head>'+mock,1)
test="""<script>
(async () => {try {
if(window.fixtureError)throw Error(window.fixtureError);
state.user={uid:'fixture'};state.schoolId='TEST';state.studentId='s';state.role='parent';
state.school.students={s:{name:'Test pupil',className:'8th'}};
const main=document.createElement('main');document.body.append(main);
renderParentHome(main);
if(main.querySelectorAll('p[lang=ur]').length!==10)throw Error('Missing Urdu parent tiles');
state.role='teacher';state.diaryClass='8th';renderDiary(main);
const input=main.querySelector('#dCw');input.value='Fractions exercise';input.dispatchEvent(new Event('input'));renderDiary(main);
if(main.querySelector('#dCw').value!=='Fractions exercise')throw Error('Diary draft lost on refresh');
state.role='accountant';
const payment={type:'PAYMENT',receiptNo:'TEST-1',amountPaise:10000,paidDate:'2026-12-01'};
state.school.payments={s:{p:payment}};
let serverRows={p:payment}, checks=0;
auth.currentUser={uid:'fixture',getIdToken:async()=> 'fixture'};
window.fetch=async (url,options)=>{
  if (url.pathname!='/schools_platform_v1/schools/TEST/payments/s.json' || options.cache!=='no-store') throw Error('Unexpected receipt lookup');
  checks++; return {ok:true,json:async()=>serverRows};
};
openReceiptsModal('s');
const print=document.querySelector('[data-print-rcp]');
if(!print || !document.querySelector('[data-wa-rcp]'))throw Error('Active receipt actions missing');
print.click();
await new Promise(resolve=>setTimeout(resolve,10));
if(!document.querySelector('[data-payment-key="p"]'))throw Error('Verified payment did not open');
// A fresh cache must not authorize copying an outdated receipt document.
const editedPayment={...payment,amountPaise:20000};
state.school.payments.s={p:editedPayment}; serverRows={p:editedPayment};
if(await confirmOpenReceipt())throw Error('Changed amount authorized an outdated receipt');
state.school.payments.s={p:payment}; serverRows={p:payment};
if(!await confirmOpenReceipt())throw Error('Unchanged receipt failed verification');
const reversal={type:'REVERSAL',receiptNo:'REV-TEST-1',originalId:'p',amountPaise:10000};
serverRows={p:payment,r:reversal};
if(await confirmOpenReceipt())throw Error('Reversed receipt passed output check');
// Exercise the still-open, previously verified receipt, not just its helper.
let outputs=0;
const originalCopy=copyText, originalBridge=window.AndroidBridge, originalShare=shareReceiptPngWhatsApp;
copyText=()=>{outputs++;};
window.AndroidBridge={printPage:()=>{outputs++;}};
shareReceiptPngWhatsApp=()=>{outputs++;};
for(const id of ['btnCopyDoc','btnPrintDoc']){
  const before=checks;
  document.getElementById(id).click();
  await new Promise(resolve=>setTimeout(resolve,10));
  if(checks!==before+1 || outputs!==0)throw Error('Reversed receipt escaped '+id);
}
// Reopen from stale local history while the server already has the reversal.
openReceiptsModal('s');
for(const selector of ['[data-wa-rcp]','[data-print-rcp]']){
  const before=checks;
  const action=document.querySelector(selector);
  if(!action)throw Error('Missing stale-history action fixture');
  action.click();
  await new Promise(resolve=>setTimeout(resolve,10));
  if(checks!==before+1 || outputs!==0 || document.querySelector('[data-payment-key="p"]'))throw Error('Reversed receipt escaped '+selector);
}
copyText=originalCopy; window.AndroidBridge=originalBridge; shareReceiptPngWhatsApp=originalShare;
state.school.payments.s=serverRows;
openReceiptsModal('s');
if(document.querySelector('[data-wa-rcp], [data-print-rcp], [data-void-rcp]') || !document.getElementById('docBody').textContent.includes('VOIDED'))throw Error('Voided receipt actions visible');
if(checks<2)throw Error('Receipt was not rechecked at export');
closeModal('modalDoc');
state.role='parent'; renderParentFees(main);
if(!main.textContent.includes('VOIDED') || !main.textContent.includes('REVERSAL'))throw Error('Parent fee history omits the reversal');
const reversalRow=[...main.querySelectorAll('div[class~="py-2.5"]')].find(row=>row.textContent.includes('REV-TEST-1'));
if(!reversalRow || !reversalRow.textContent.includes(formatINR(-100)))throw Error('Parent reversal amount must be negative');
state.role='admin';state.attClass='8th';state.attDate='2026-12-01';state.connected=true;state.academicSessionLoaded=true;state.school.academicSession='2026-27';
state.school.students.t={name:'Second pupil',className:'8th'};
const writes=[],receipts={};let serial=0;firebase.database.ServerValue={TIMESTAMP:1};
const mockRef=updateFn=>()=>({push:()=>({key:('test'+(++serial)).padEnd(20,'x')}),child:path=>({once:async()=>({val:()=>receipts[path]||null})}),update:updateFn});
const capture=async fields=>{writes.push(fields);for(const [k,v] of Object.entries(fields))if(k.startsWith('academicReceipts/'))receipts[k]=v;};
db.ref=mockRef(capture);
const settle=()=>new Promise(resolve=>setTimeout(resolve,0));
for(const meeting of ['Morning','Afternoon']){
  state.attMeeting=meeting;
  renderAttendance(main);main.querySelector('#btnAllP').click();
  if(meeting==='Afternoon')main.querySelector('[data-att="t"][data-val="A"]').click();
  main.querySelector('#btnSaveAtt').click(); await settle();
}
if(writes.length!==2 || writes[0]['attendance/2026-12-01 Morning/t']!=='P' || writes[1]['attendance/2026-12-01 Afternoon/t']!=='A')throw Error('Two-meeting register failed');
for(const [i,meeting] of ['Morning','Afternoon'].entries())for(const pupil of ['s','t']){
  const key='2026-12-01 '+meeting;
  if(!writes[i]['attendance/'+key+'/'+pupil] || writes[i]['attendance/'+key+'/'+pupil]!==writes[i]['attendanceByStudent/'+pupil+'/'+key])throw Error('Attendance indexes disagree');
}
state.school.attendance={'2026-12-01 Afternoon':{s:'P',t:'A'}};
renderAttendance(main);main.querySelector('[data-att="s"][data-val="A"]').click();main.querySelector('#btnSaveAtt').click();
await settle();
if(writes.length!==3 || writes[2]['attendance/2026-12-01 Afternoon/s']!=='A' ||
   writes[2]['attendanceByStudent/s/2026-12-01 Afternoon']!=='A' ||
   'attendance/2026-12-01 Afternoon/t' in writes[2] || 'attendanceByStudent/t/2026-12-01 Afternoon' in writes[2])throw Error('Single correction failed or rewrote another pupil');
// Re-render while a save is pending, then reject it: the new Save control must recover.
let rejectSave;
db.ref=mockRef(()=>new Promise((resolve,reject)=>{rejectSave=reject;}));
main.querySelector('[data-att="s"][data-val="A"]').click();
main.querySelector('#btnSaveAtt').click();await settle();
renderAttendance(main);
main.querySelector('[data-att="s"][data-val="L"]').click();
if(!main.querySelector('#btnSaveAtt').disabled || !rejectSave)throw Error('Pending attendance save was not protected');
rejectSave(Error('fixture offline'));
await settle();
if(main.querySelector('#btnSaveAtt').disabled)throw Error('Attendance save did not recover after rerender and failure');
db.ref=mockRef(capture);state.connected=false;state.attDate='2026-12-02';renderAttendance(main);main.querySelector('#btnAllP').click();main.querySelector('#btnSaveAtt').click();
if(writes.length!==3||!main.textContent.includes('Queued'))throw Error('Offline save not queued');
state.connected=true;await syncStoredReceipts();await settle();
if(!writes.some(w=>w['attendance/2026-12-02 Afternoon/s']==='P'))throw Error('Reconnect did not replay queued register');
// A school update can arrive between submitting the login and receiving its result.
{
state.user={uid:'fixture'};state.schoolId='TEST';state.role='admin';
state.activeTab='campus';state.campusSubTab='logins';
const wait=ms=>new Promise(done=>setTimeout(done,ms));
let saved={},calls=0;
db.ref=path=>({orderByChild(){return this},equalTo(){return this},once:async()=>{const result=path==='user_roles'?{...saved}:true;return {val:()=>result}}});
window.issueSchoolAccount=async args=>{
 calls++;await wait(315);
 saved.newuid={...args.record,schoolId:args.schoolId,loginEmail:args.email};
 return 'Login ready';
};
renderApp();await wait(5);
const form=document.querySelector('form[data-issue-login]');
if(!form)throw Error('Missing form');
form.elements.identifier.value='QA Teacher';
form.elements.pin.value='123456';
form.querySelector('button').click();
if(calls!==1)throw Error('No submit');
scheduleSchoolRender();
await wait(175);
const visibleForm=document.querySelector('form[data-issue-login]');
const replaced=visibleForm!==form;
await wait(400);
if(!saved.newuid)throw Error('Teacher login operation did not complete');
if(!document.querySelector('[data-staff-logins]').textContent.includes('teacher.test.qateacher@edupulse.app'))throw Error('New teacher absent after unrelated school refresh. Replaced form '+replaced);
if(document.querySelector('form[data-issue-login]').elements.pin.value)throw Error('PIN not cleared');
const next=document.querySelector('form[data-issue-login]');
next.elements.identifier.value='Some draft';
next.elements.pin.value='123456';
renderApp();
if(!next.isConnected)throw Error('Unrelated school refresh cleared the login draft');
state.user={uid:'different-admin'};
renderApp();
if(next.isConnected || document.querySelector('form[data-issue-login]').elements.pin.value)throw Error('Draft carried across accounts');
}
document.body.dataset.fixture='passed';
} catch(e){document.body.dataset.fixture=e.message;}})();
</script>"""
prefix, suffix = s.rsplit('</body>',1)
s = prefix + test + '</body>' + suffix
import subprocess
import tempfile
with tempfile.TemporaryDirectory() as folder:
    fixture = Path(folder) / 'school.html'
    fixture.write_text(s)
    browser = shutil.which('google-chrome') or shutil.which('chromium')
    if not browser:
        raise RuntimeError('Chrome or Chromium is required')
    result = subprocess.run([browser, '--headless', '--no-sandbox', '--disable-gpu',
        '--disable-background-networking', '--virtual-time-budget=4500', '--user-data-dir=' + folder + '/profile', '--dump-dom',
        fixture.as_uri()], timeout=30, capture_output=True, text=True, check=True)
    match = re.search(r'<body[^>]*data-fixture="([^"]*)"', result.stdout)
    if not match or match.group(1) != 'passed':
        raise RuntimeError(match.group(1) if match else 'Fixture did not complete')
    print('Four-role browser checks passed, including both attendance meetings, fee reversals, parent navigation and diary drafts.')
