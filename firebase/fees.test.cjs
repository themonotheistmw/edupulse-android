const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertFails } = require('@firebase/rules-unit-testing');

async function run() {
  const source = fs.readFileSync('../app/src/main/assets/fee-posting.js', 'utf8');
  assert.equal(source, fs.readFileSync('../founder/web/fee-posting.js', 'utf8'));
  const ctx = vm.createContext({ firebase: { database: { ServerValue: { TIMESTAMP: {'.sv':'timestamp'} } } } });
  vm.runInContext(source, ctx);
  const env = await initializeTestEnvironment({ projectId: 'demo-edupulse', database: {host:'127.0.0.1',port:9000, rules: fs.readFileSync('database.rules.json','utf8')} });
  const path = 'schools_platform_v1/schools/A';
  try {
    await env.withSecurityRulesDisabled(async c => c.database().ref().set({
      founders:{owner:true},user_roles:{admin:{schoolId:'A',role:'admin'},teacher:{schoolId:'A',role:'teacher'},other:{schoolId:'A',role:'teacher'},a:{schoolId:'A',role:'accountant'},b:{schoolId:'B',role:'accountant'},foreignAdmin:{schoolId:'B',role:'admin'},foreignTeacher:{schoolId:'B',role:'teacher'},p:{schoolId:'A',role:'parent',studentId:'s'}},
      schools_platform_v1:{schools:{A:{status:'Active',students:{s:{name:'Example',className:'8th',feeBalance:100,totalPaid:0},t:{name:'Second'}}}}},
      founder_passcode_vault:{fixture:true}
    }));
    const acct=env.authenticatedContext('a').database(), owner=env.authenticatedContext('owner').database();
    const teacherClient = env.authenticatedContext('teacher').database();
    await owner.ref('user_roles/admin').remove();
    const teacherName = teacherClient.ref(path + '/name');
    let release, rejectUpdate;
    const received = new Promise((resolve, reject) => { release = resolve; rejectUpdate = reject; });
    const timer = setTimeout(() => rejectUpdate(Error('School listener timed out')), 10000);
    const listen = teacherName.on('value', snap => {
      if (snap.val() === 'Updated school') release();
    }, rejectUpdate);
    try {
      await owner.ref(path + '/name').set('Updated school');
      await received;
    } finally { clearTimeout(timer); teacherName.off('value', listen); }
    await owner.ref(path + '/timetable/8th/Mon/P1').set({subject:'Math', teacher:'Example'});
    assert.equal((await teacherClient.ref(path + '/timetable/8th/Mon/P1/subject').get()).val(), 'Math');
    await owner.ref('user_roles/admin').set({role:'admin', schoolId:'A', displayName:'Appointed admin'});
    const post=(db,actor,details)=>ctx.postSchoolFee(db,'A','s',details,actor,'2026-11-27');
    const req=(id,rupees)=>({id,type:'PAYMENT',amountPaise:rupees*100});
    for (const db of [acct,owner,env.unauthenticatedContext().database()]) {
      await assertFails(db.ref('founder_passcode_vault').once('value'));
      await assertFails(db.ref('founder_passcode_vault/new').set('fixture'));
    }
    await assertFails(env.authenticatedContext('b').database().ref(path+'/students').once('value'));
    await assertFails(env.authenticatedContext('p').database().ref(path+'/students/t').once('value'));
    await assertFails(acct.ref(path+'/students/s/name').set('Changed'));
    await assertFails(acct.ref(path+'/students/s/feeBalance').set(12));
    await assertFails(acct.ref(path+'/payments/s/partial').set({type:'PAYMENT',amountPaise:100,receiptNo:'x',recordedBy:'a',recordedAt:1}));
    const first=req('one',30), second=req('two',20);
    await Promise.all([post(acct,'a',first),post(owner,'owner',second)]);
    await post(acct,'a',first);
    const student=()=>owner.ref(path+'/students/s').get().then(s=>s.val());
    assert.equal((await student()).feeBalance,50); assert.equal((await student()).totalPaid,50);
    // Database rules must reject excess money and waivers even from an old client.
    await assert.rejects(post(acct,'a',req('excess',75)));
    await assert.rejects(post(acct,'a',{id:'excess-waiver',type:'WAIVER',amountPaise:7500}));
    assert.equal((await student()).feeBalance,50);
    assert.equal((await student()).totalPaid,50);
    const third=req('three',50);await post(acct,'a',third);
    const reverse={id:'rev_three',originalId:'three',type:'REVERSAL',amountPaise:5000,receiptNo:'REV-'+third.receiptNo};
    await post(acct,'a',reverse);await post(acct,'a',reverse);
    assert.equal((await student()).feeBalance,50);assert.equal((await student()).totalPaid,50);
    await post(acct,'a',{id:'waiver',type:'WAIVER',amountPaise:1000});
    assert.equal((await student()).feeBalance,40);assert.equal((await student()).totalPaid,50);
    const booked=(await owner.ref(path+'/payments/s').get()).val();
    assert.equal(Object.keys(booked).length,5);
    assert.equal(new Set(Object.values(booked).map(p=>p.receiptNo)).size,5);
    for(const payment of Object.values(booked)){
      const audit=(await owner.ref(path+'/auditLogs/'+payment.auditId).get()).val();
      assert.equal(audit.details.paymentId,payment.id);
      assert.equal(audit.details.amountPaise,payment.amountPaise);
      assert.equal((await owner.ref(path+'/receiptNumbers/'+payment.receiptNo).get()).val().paymentId,payment.id);
    }
    const sequenceBefore=(await owner.ref(path+'/receiptCounter').get()).val();
    await assert.rejects(post(acct,'a',req('invalid_excess',1000)));
    assert.equal((await owner.ref(path+'/receiptCounter').get()).val(),sequenceBefore);
    const recover=acct.ref(path+'/feeRecovery/a/s');
    await recover.set({id:'cancelled_fee',digest:'a'.repeat(64),createdAt:Date.now()});
    await assertFails(recover.set({id:'replacement',digest:'b'.repeat(64),createdAt:Date.now()}));
    await assertFails(teacherClient.ref(path+'/feeRecovery/a/s').once('value'));
    await assertFails(acct.ref(path+'/feeCancellations/s/not_owned').set({actorUid:'a',recordedAt:Date.now(),reason:'NO_CASH_RETAINED'}));
    await acct.ref(path+'/feeCancellations/s/cancelled_fee').set({actorUid:'a',recordedAt:Date.now(),reason:'NO_CASH_RETAINED'});
    await assert.rejects(post(acct,'a',req('cancelled_fee',1)),/cancelled/);
    assert.equal((await owner.ref(path+'/receiptCounter').get()).val(),sequenceBefore);
    await recover.set({id:'replacement',digest:'b'.repeat(64),createdAt:Date.now()});
    await assertFails(acct.ref(path+'/feeCancellations/s/one').set({actorUid:'a',recordedAt:Date.now(),reason:'NO_CASH_RETAINED'}));
    await assertFails(teacherClient.ref(path+'/auditLogs/fake_fee').set({actorUid:'teacher',role:'teacher',action:'RECORD_PAYMENT',target:'s',recordedAt:Date.now(),details:{paymentId:'fake',receiptNo:'fake',amountPaise:100}}));
    await env.withSecurityRulesDisabled(async operator => {
      await operator.database().ref(path+'/payments/s/legacy').set({type:'PAYMENT',amountPaise:250,receiptNo:'old'});
    });
    await assert.rejects(post(acct,'a',{id:'rev_legacy',originalId:'legacy',type:'REVERSAL',amountPaise:250,receiptNo:'REV-old'}),/balance review/);
    const admin = env.authenticatedContext('admin').database();
    const teacher = env.authenticatedContext('teacher').database();
    const other = env.authenticatedContext('other').database();
    await admin.ref(path+'/classTeachers/8th').set('teacher');
    await admin.ref('user_roles').orderByChild('schoolId').equalTo('A').once('value');
    await assertFails(admin.ref('user_roles').once('value'));
    // EP-001: the School client listens at the collection, while families read only their own child.
    await admin.ref(path+'/marks').once('value');
    await teacher.ref(path+'/marks').once('value');
    await owner.ref(path+'/marks').once('value');
    await assertFails(acct.ref(path+'/marks').once('value'));
    await assertFails(env.authenticatedContext('b').database().ref(path+'/marks').once('value'));
    for (const uid of ['foreignAdmin','foreignTeacher']) await assertFails(env.authenticatedContext(uid).database().ref(path+'/marks').once('value'));
    for(const module of ['expenses','ledgerEntries']) {
      const entry=acct.ref(path+'/'+module+'/fixture');
      const record={id:'fixture',amount:25,amountPaise:2500,actorUid:'a',title:'Synthetic voucher',kind:'DEBIT'};
      await entry.set(record);
      await assertFails(entry.update({amount:30,amountPaise:3000}));
      await assertFails(entry.remove());
      await assertFails(admin.ref(path+'/'+module+'/fixture').remove());
      await assertFails(teacher.ref(path+'/'+module).once('value'));
      await assertFails(acct.ref(path+'/'+module+'/bad').set({...record,id:'bad',amountPaise:1}));
    }
    // Even legacy schools must not expose financial fields to teachers.
    await assertFails(teacher.ref(path+'/students').once('value'));
    await assertFails(teacher.ref(path+'/students/s/feeBalance').once('value'));
    await assertFails(teacher.ref(path+'/teacherRosterEnabled').set(true));
    await env.withSecurityRulesDisabled(async operator=>{
      await operator.database().ref(path).update({teacherRosterEnabled:true,teacherRoster:{s:{name:'Example',className:'8th'},t:{name:'Second'}}});
    });
    await assertFails(teacher.ref(path+'/students').once('value'));
    await assertFails(teacher.ref(path+'/students/s/feeBalance').once('value'));
    assert.deepEqual((await teacher.ref(path+'/teacherRoster/s').get()).val(),{name:'Example',className:'8th'});
    await assertFails(env.authenticatedContext('foreignTeacher').database().ref(path+'/teacherRoster').once('value'));
    await assertFails(teacher.ref(path+'/teacherRoster/s/feeBalance').set(123));
    await admin.ref(path+'/students/s').once('value');
    await acct.ref(path+'/students/s').once('value');
    await assertFails(admin.ref(path+'/students/s/name').set('Unpaired edit'));
    await assertFails(admin.ref(path+'/teacherRoster/s/name').set('Unpaired projection'));
    await assertFails(admin.ref(path+'/teacherRoster/s/feeBalance').set(123));
    await assertFails(admin.ref(path+'/teacherRoster/s').remove());
    await admin.ref(path).update({'students/s/name':'Renamed','teacherRoster/s/name':'Renamed'});
    assert.equal((await teacher.ref(path+'/teacherRoster/s/name').get()).val(),'Renamed');
    await assertFails(admin.ref(path+'/students/new').set({id:'new',name:'New pupil'}));
    await admin.ref(path).update({'students/new':{id:'new',name:'New pupil'},'teacherRoster/new':{id:'new',name:'New pupil'}});
    assert.equal((await teacher.ref(path+'/teacherRoster/new/name').get()).val(),'New pupil');
    await assertFails(owner.ref(path+'/teacherRosterEnabled').set(false));
    await env.withSecurityRulesDisabled(async operator=>operator.database().ref(path).update({teacherRosterEnabled:false,'students/s/name':'Example','students/new':null,'teacherRoster':null}));
    // New schools must require approved installations; legacy fixtures may migrate explicitly.
    await assertFails(owner.ref('schools_platform_v1/schools/NO_ENFORCEMENT').set({status:'Active',teacherRosterEnabled:true}));
    const deviceId='a'.repeat(64);
    await env.withSecurityRulesDisabled(async operator=>operator.database().ref(path).update({
      installationEnforced:true,licensedInstallations:{[deviceId]:{publicKey:'synthetic',enabled:true,expiresAt:Date.now()+60000}}
    }));
    await assertFails(teacher.ref(path+'/marks').once('value'));
    await assertFails(admin.ref(path+'/students').once('value'));
    const licensed=env.authenticatedContext('teacher',{edupulseInstallationId:deviceId,edupulseInstallationSchool:'A'}).database();
    await licensed.ref(path+'/marks').once('value');
    await assertFails(owner.ref(path+'/installationEnforced').set(false));
    const changeStatus=async(status)=>{
      const previousStatus=(await owner.ref(path+'/status').get()).val();
      const key=owner.ref(path+'/auditLogs').push().key;
      await owner.ref(path).update({status,statusChangeId:key,['auditLogs/'+key]:{actorUid:'owner',role:'founder',action:'TOGGLE_SCHOOL_STATUS',target:'A',details:{previousStatus,status},recordedAt:Date.now()}});
    };
    await assertFails(owner.ref(path+'/status').set('Paused'));
    await changeStatus('Paused');
    await assertFails(licensed.ref(path+'/marks').once('value'));
    await assertFails(licensed.ref(path+'/diaries/paused').set({postedByUid:'teacher',className:'8th'}));
    await changeStatus('Active');
    await env.withSecurityRulesDisabled(async operator=>operator.database().ref(path+'/licenseExpiresAt').set(Date.now()-1000));
    await assertFails(licensed.ref(path+'/marks').once('value'));
    await env.withSecurityRulesDisabled(async operator=>operator.database().ref(path+'/licenseExpiresAt').remove());
    await env.withSecurityRulesDisabled(async operator=>operator.database().ref(path+'/licensedInstallations/'+deviceId+'/expiresAt').set(Date.now()-1000));
    await assertFails(licensed.ref(path+'/marks').once('value'));
    await env.withSecurityRulesDisabled(async operator=>operator.database().ref(path+'/licensedInstallations/'+deviceId+'/expiresAt').set(Date.now()+60000));
    await assertFails(env.authenticatedContext('teacher',{edupulseInstallationId:deviceId,edupulseInstallationSchool:'B'}).database().ref(path+'/marks').once('value'));
    await assertFails(licensed.ref(path+'/licensedInstallations/'+deviceId+'/enabled').set(false));
    await owner.ref(path+'/licensedInstallations/'+deviceId+'/enabled').set(false);
    await assertFails(licensed.ref(path+'/marks').once('value'));
    await env.withSecurityRulesDisabled(async operator=>operator.database().ref(path+'/installationEnforced').set(false));
    const parentMarks = env.authenticatedContext('p').database().ref(path+'/marks');
    await assertFails(parentMarks.once('value'));
    await parentMarks.child('s').once('value');
    await assertFails(parentMarks.child('t').once('value'));
    // Teachers may maintain their own diaries, not impersonate other teachers.
    const ownDiary=teacher.ref(path+'/diaries/own');
    await ownDiary.set({postedByUid:'teacher',className:'8th',subject:'Maths'});
    await assertFails(other.ref(path+'/diaries/own').remove());
    await assertFails(other.ref(path+'/diaries/own').update({subject:'English'}));
    await assertFails(teacher.ref(path+'/diaries/impersonated').set({postedByUid:'other'}));
    await ownDiary.remove();
    await admin.ref(path+'/diaries/legacy').set({postedBy:'Legacy Teacher'});
    await assertFails(teacher.ref(path+'/diaries/legacy').remove());
    await admin.ref(path+'/diaries/legacy').remove();
    // Only an administrator/Founder can publish (lock) a term.
    const term=teacher.ref(path+'/marks/s/Term 1');
    await term.set({_locked:false,Maths:60});
    await assertFails(term.update({_locked:true}));
    await admin.ref(path+'/marks/s/Term 1/_locked').set(true);
    await assertFails(term.update({Maths:70}));
    await admin.ref(path+'/marks/s/Term 1').remove();
    const register = meeting => ({['attendance/2026-11-28 '+meeting+'/s']:meeting==='Morning'?'P':'A',
      ['attendanceByStudent/s/2026-11-28 '+meeting]:meeting==='Morning'?'P':'A'});
    await admin.ref(path+'/classTeachers/8th').remove();
    await assertFails(teacher.ref(path).update(register('Morning')));
    await admin.ref(path+'/classTeachers/8th').set('teacher');
    await teacher.ref(path).update(register('Morning'));
    await teacher.ref(path).update(register('Afternoon'));
    await assertFails(other.ref(path).update(register('Morning')));
    assert.deepEqual((await owner.ref(path+'/attendanceByStudent/s').get()).val(),{'2026-11-28 Morning':'P','2026-11-28 Afternoon':'A'});
    const bill = {'students/s/feeBalance':{'.sv':{increment:50}},'billedMonths/2026-11':{billedBy:'admin',billedAt:1,count:1}};
    await admin.ref(path).update(bill);
    await assertFails(admin.ref(path).update(bill));
    assert.equal((await student()).feeBalance,90);
    for(const module of ['admissions','examDatesheet','expenses','gatePasses','ledgerEntries','libraryBooks','libraryIssues','payroll','ptmSlots','staff','staffLeaves','studentLeaves','transport']){
      await admin.ref(path+'/'+module).once('value');
      await assertFails(env.authenticatedContext('b').database().ref(path+'/'+module).once('value'));
    }
    vm.runInContext(fs.readFileSync('../founder/web/session-close.js','utf8'),ctx);
    await admin.ref(path+'/students/s/routeId').set('north');
    await admin.ref(path+'/transport/north').set({routeName:'North'});
    const family = env.authenticatedContext('p').database();
    assert.equal((await family.ref(path+'/transport/north/routeName').once('value')).val(),'North');
    await assertFails(family.ref(path+'/transport/south').once('value'));
    await assertFails(family.ref(path+'/transport').once('value'));
    const meeting = 'ptmSlots/one';
    await admin.ref(path+'/'+meeting).set({className:'8th',availableClass:'8th',date:'test'});
    const meetings = family.ref(path+'/ptmSlots');
    await assertFails(meetings.once('value'));
    await assertFails(meetings.orderByChild('availableClass').equalTo('7th').once('value'));
    assert.equal((await meetings.orderByChild('availableClass').equalTo('8th').once('value')).numChildren(),1);
    const booking = {availableClass:null,bookedByStudentId:'s',bookedByName:'Example'};
    await assertFails(meetings.child('one').update({...booking,date:'changed'}));
    await meetings.child('one').update(booking);
    assert.equal((await meetings.orderByChild('availableClass').equalTo('8th').once('value')).numChildren(),0);
    assert.equal((await meetings.orderByChild('bookedByStudentId').equalTo('s').once('value')).numChildren(),1);
    await assertFails(meetings.child('one').update({bookedByName:'Changed'}));
    const schoolRef = owner.ref(path);
    const snapshot = (await schoolRef.once('value')).val();
    const close = decisions => ctx.prepareSessionClose(snapshot,'2026','2027','8th',decisions,['7th','8th'],'owner',123);
    assert.throws(()=>close({s:'Promote',t:'Retain'}), /outcome/);
    assert.throws(()=>close({s:'Graduate'}), /roster/);
    const reviewed = close({s:'Graduate',t:'Retain'});
    await assertFails(admin.ref('sessionCloseRequests/A').set({actor:'admin'}));
    await owner.ref('sessionCloseRequests/A').set({actor:'owner'});
    await assertFails(ctx.commitSessionClose(schoolRef,snapshot,reviewed));
    await env.withSecurityRulesDisabled(async operator => {
    const operatorRef = operator.database().ref(path);
    const tx = await ctx.commitSessionClose(operatorRef,snapshot,reviewed);
    assert.equal(tx.committed,true);
    assert.equal((await ctx.commitSessionClose(operatorRef,snapshot,reviewed)).committed,false);
    const closed = tx.snapshot.val();
    assert.equal(closed.students.s.feeBalance,90);
    assert.equal(closed.students.s.status,'Left');
    assert.deepEqual(closed.archives['2026'].attendance,snapshot.attendance);
    assert.deepEqual(closed.payments,snapshot.payments);
    assert.deepEqual(closed.billedMonths,snapshot.billedMonths);
    assert.throws(()=>ctx.prepareSessionClose(closed,'2026','2027','8th',{},['8th'],'owner',123), /archived/);
    vm.runInContext(fs.readFileSync('../founder/web/school-export.js','utf8'),ctx);
    const exported = JSON.parse(JSON.stringify(ctx.createSchoolExport('A',{...closed,sheetsSyncConfig:{secret:'fixture'}},'test')));
    assert.equal(exported.school.sheetsSyncConfig,undefined);
    const recovery = operatorRef.root.child('schools_platform_v1/schools/isolated-recovery-test');
    await recovery.set(exported.school);
    const recovered = (await recovery.once('value')).val();
    assert.deepEqual(recovered,closed);
    });
    // Admission conversion must commit the linked record and state together, only once.
    const leadKey='adm_fixture', linked='lead_'+leadKey;
    await admin.ref(path+'/admissions/'+leadKey).set({studentName:'Synthetic pupil',targetClass:'8th',status:'Enquiry'});
    const conversion={
      ['students/'+linked]:{id:linked,sourceAdmissionId:leadKey,admNo:'TMP-'+leadKey,name:'Synthetic pupil',className:'8th'},
      ['admissions/'+leadKey+'/status']:'Admitted',
      ['admissions/'+leadKey+'/admittedStudentId']:linked
    };
    await assertFails(admin.ref(path+'/admissions/'+leadKey).update({status:'Admitted'}));
    await assertFails(admin.ref(path+'/admissions/'+leadKey).update({status:'Admitted',admittedStudentId:linked}));
    await admin.ref(path).update(conversion);
    assert.equal((await admin.ref(path+'/admissions/'+leadKey+'/admittedStudentId').once('value')).val(),linked);
    await assertFails(admin.ref(path).update(conversion));
    assert.equal((await admin.ref(path+'/students/'+linked+'/name').once('value')).val(),'Synthetic pupil');
    // Existing schools without a license field stay operational until the Founder opts in.
    const entitlement=path+'/licenseExpiresAt';
    const counter=acct.ref(path+'/receiptCounter');
    const validCounter=(await owner.ref(path+'/receiptCounter').get()).val()+1;
    await assertFails(counter.set(validCounter));
    await admin.ref(path+'/marks').once('value');
    await assertFails(admin.ref(entitlement).set(Date.now()+86400000));
    await assertFails(env.authenticatedContext('b').database().ref(entitlement).once('value'));
    await env.withSecurityRulesDisabled(async operator => {
      await operator.database().ref(entitlement).set(Date.now()-60000);
    });
    assert((await admin.ref(entitlement).once('value')).val()<Date.now());
    await assertFails(admin.ref(path+'/marks').once('value'));
    await assertFails(teacher.ref(path).update(register('Morning')));
    await assertFails(counter.set(validCounter+1));
    await owner.ref(path+'/students').once('value'); // Founder retains recovery access.
    const previousExpiresAt=(await owner.ref(entitlement).get()).val();
    const licenseExpiresAt=Date.now()+86400000;
    await assertFails(owner.ref(entitlement).set(licenseExpiresAt));
    const licensePatch=(key,previous,expires)=>({licenseExpiresAt:expires,licenseChangeId:key,
      ['auditLogs/'+key]:{actorUid:'owner',role:'founder',action:'SET_SCHOOL_LICENSE',target:'A',
        details:{previousExpiresAt:previous,licenseExpiresAt:expires},recordedAt:{'.sv':'timestamp'}}});
    await assertFails(owner.ref(path).update(licensePatch('stale_license',previousExpiresAt-1,licenseExpiresAt)));
    await owner.ref(path).update(licensePatch('license_renewal',previousExpiresAt,licenseExpiresAt));
    assert.equal((await owner.ref(path+'/auditLogs/license_renewal/details/licenseExpiresAt').get()).val(),licenseExpiresAt);
    await assertFails(owner.ref(path).update(licensePatch('license_renewal',licenseExpiresAt,licenseExpiresAt+1000)));
    await admin.ref(path+'/marks').once('value');
    await teacher.ref(path+'/marks').once('value');
    await changeStatus('Paused');
    await assertFails(counter.set(validCounter+1));
    await assertFails(teacher.ref(path).update(register('Morning')));
    await assertFails(admin.ref(path+'/marks').once('value'));
    await assertFails(teacher.ref(path+'/marks').once('value'));
    await assertFails(admin.ref(path+'/admissions/test').set({name:'test'}));
    // A separate, synthetic v2 school validates integer math and legacy-client rejection.
    const cpath='schools_platform_v1/schools/C';
    await env.withSecurityRulesDisabled(async operator=>{
      const db=operator.database();
      await db.ref('user_roles/ca').set({schoolId:'C',role:'accountant'});
      await db.ref('user_roles/cadmin').set({schoolId:'C',role:'admin'});
      await db.ref(cpath).set({status:'Active',moneySchemaVersion:2,receiptCounter:100,students:{s:{
        name:'Paise fixture',className:'8th',feeBalance:0.3,totalPaid:0,monthlyFee:0.1,transportFee:0.2,
        feeBalancePaise:30,totalPaidPaise:0,monthlyFeePaise:10,transportFeePaise:20}}});
    });
    const ca=env.authenticatedContext('ca').database(), cadmin=env.authenticatedContext('cadmin').database();
    const moneyPost=(details)=>ctx.postSchoolFee(ca,'C','s',details,'ca','2026-12-01');
    const firstPaise={id:'p1',type:'PAYMENT',amountPaise:10};
    const receipt=await moneyPost(firstPaise);
    // A restarted process reconstructs the same intent without its allocated receipt number.
    const counterBefore=(await owner.ref(cpath+'/receiptCounter').get()).val();
    assert.equal(await moneyPost({id:'p1',type:'PAYMENT',amountPaise:10}),receipt);
    assert.equal((await owner.ref(cpath+'/receiptCounter').get()).val(),counterBefore);
    await moneyPost({id:'p2',type:'PAYMENT',amountPaise:20});
    const cs=()=>owner.ref(cpath+'/students/s').get().then(s=>s.val());
    assert.equal((await cs()).feeBalancePaise,0);assert.equal((await cs()).feeBalance,0);
    assert.equal((await cs()).totalPaidPaise,30);assert.equal((await cs()).totalPaid,0.3);
    await assertFails(cadmin.ref(cpath+'/students/s').update({feeBalance:50,feeBalancePaise:5000}));
    await assertFails(cadmin.ref(cpath+'/students/s').remove());
    await assert.rejects(moneyPost({id:'excess',type:'PAYMENT',amountPaise:1}));
    await moneyPost({id:'rev_p1',type:'REVERSAL',amountPaise:10,originalId:'p1',receiptNo:'REV-'+firstPaise.receiptNo});
    assert.equal((await cs()).feeBalancePaise,10);assert.equal((await cs()).totalPaidPaise,20);
    await assertFails(cadmin.ref(cpath+'/students/s/feeBalance').set(1));
    const canonicalBill={'students/s/feeBalance':{'.sv':{increment:0.3}},'students/s/feeBalancePaise':{'.sv':{increment:30}},'students/s/lastBillingMonth':'2026-12','billedMonths/2026-12':{billedBy:'cadmin',billedAt:1,count:1}};
    await cadmin.ref(cpath).update(canonicalBill);
    assert.equal((await cs()).feeBalancePaise,40);
    await assertFails(cadmin.ref(cpath).update(canonicalBill));
    console.log('Passed vault isolation, tenant and device scoping, append-only ledger, canonical paise, concurrent posting, retry, waiver and reversal checks.');
  } finally { await env.cleanup(); }
}
run().then(()=>process.exit(0), e=>{console.error(e);process.exit(1);});
