'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {test}=require('node:test');
const {prepareSessionClose}=require('./account-service/session-close.js');
const source=fs.readFileSync(require('node:path').join(__dirname,'../app/src/main/assets/index.html'),'utf8');
function section(start,end,extras,ret){const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a);return vm.runInNewContext(source.slice(a,b)+';'+ret,extras);}
test('marks recommendation handles threshold, graduation, absence and incomplete data',()=>{
 const f=section('    function recommendPromotion','    function openPromotionReview',{},'recommendPromotion');
 const cases=[[{Math:40,English:33},['Math','English'],100,33,0,1,'Promote'],[{Math:33},['Math'],100,33,1,1,'Graduate'],[{Math:32},['Math'],100,33,0,1,'Retain'],[{Math:'AB'},['Math'],100,33,0,1,'Retain'],[{Math:60},['Math','English'],100,33,0,1,''],[{Math:101},['Math'],100,33,0,1,'']];
 for(const c of cases)assert.equal(f(...c.slice(0,6)),c[6]);
});
test('session close carries money forward, archives marks and prevents reused session IDs',()=>{
 const school={academicSession:'2026-27',students:{s:{className:'7th',feeBalancePaise:1234},t:{className:'8th'}},marks:{s:{T:{Math:55}}},ledgerEntries:{a:{amountPaise:100}},teacherRosterEnabled:true,promotionPlan:{ending:'2026-27'}};
 const args=['2026-27','2027-28','8th',{s:'Promote',t:'Graduate'},['7th','8th'],'owner',1];
 const out=prepareSessionClose(school,...args);
 assert.equal(out.students.s.className,'8th');assert.equal(out.students.s.feeBalancePaise,1234);assert.equal(out.students.t.status,'Left');assert.equal(out.archives['2026-27'].marks.s.T.Math,55);assert.equal(out.archives['2026-27'].ledgerEntries.a.amountPaise,100);assert.equal(out.teacherRoster.s.feeBalancePaise,undefined);assert.equal(out.promotionPlan,null);
 assert.throws(()=>prepareSessionClose({...school,archives:{'2027-28':{}}},...args));assert.throws(()=>prepareSessionClose(out,...args));
 assert.equal(prepareSessionClose({students:{}},'2026-27','2027-28','8th',{},['8th'],'owner',1).academicSession,'2027-28');
});
test('atomic patch includes immutable receipt, both attendance indexes, audit and mark deletion',()=>{
 const p=section('    const missingAcademicValue=','    let receiptSyncRunning',{serverTimestamp:()=>123},'({academicReceiptPatch,receiptEqual,encodeAcademicValue})');
 const att={kind:'attendance',session:'2026',target:'2026-12-10 Morning',term:'',className:'7th',edits:{s:{before:'__MISSING__',after:'P'}}};
 const mark={kind:'marks',session:'2026',target:'s',term:'Term 1',className:'7th',edits:{Math:{before:55,after:'__MISSING__'}}};
 const a=p.academicReceiptPatch('actor','id',att,'teacher'),b=p.academicReceiptPatch('actor','id',mark,'teacher');
 assert.equal(a['attendance/2026-12-10 Morning/s'],'P');assert.equal(a['attendanceByStudent/s/2026-12-10 Morning'],'P');assert.equal(a['academicReceipts/actor/id'],att);assert.equal(b['marks/s/Term 1/Math'],null);assert.equal(b['auditLogs/id'].recordedAt,123);assert(p.receiptEqual(att,JSON.parse(JSON.stringify(att))));assert(!p.receiptEqual(att,mark));assert.equal(p.encodeAcademicValue(null),'__MISSING__');
});
