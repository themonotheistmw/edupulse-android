const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('app/src/main/assets/index.html', 'utf8');
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
new vm.Script(script);
assert.doesNotMatch(html, /data-role="superadmin"|<script src="https?:|const DEFAULT_PLATFORM = .{400}/);
const init = script.lastIndexOf('      populateStaticDropdowns();');
assert.ok(init > 0);
const ctx = {window:{}, localStorage:{getItem(){return null},setItem(){}}, Blob, console,
  document:{getElementById(id){return fields[id]}}, crypto:require('node:crypto').webcrypto};
const fields = Object.fromEntries(['reminderKind','chargeName','reminderAmount','reminderDate','noticeCount','loginPinInput'].map(id=>[id,{value:''}]));
const expose = `
  globalThis.api = {outstanding, reminderPhone, studentKey, uniqueLedgerStudent, visibleNotices, reminderDraft,
    select(school, stu, role) { platform.schools[school.code] = school; activeSession = {role,schoolCode:school.code}; reminderTarget = {school:school.code,key:studentKey(stu)}; },
    enterPortal, role(){return activeSession.role;}
  };
})();`;
vm.runInNewContext(script.slice(0, init)+expose,ctx);
const api=ctx.api;
const one={id:'x',admNo:'41',className:'2',name:'Example A',phone:'9876543210',monthlyFee:500,feeBalance:100,monthlyApplied:200};
const two={...one,className:'3',name:'Example B'};
const school={code:'TEST',name:'Test School', students:[one,two]};
assert.equal(api.outstanding(one),400);
assert.equal(api.outstanding({...one,monthlyApplied:500,feeBalance:0}),0);
assert.equal(api.uniqueLedgerStudent(school,api.studentKey(two)),two);
assert.equal(api.uniqueLedgerStudent({...school,students:[one,{...one}]},api.studentKey(one)),null);
assert.equal(api.reminderPhone('+91 98765-43210'),'919876543210');
assert.equal(api.reminderPhone('unknown'),'');
fields.reminderKind.value='Other charge'; fields.chargeName.value='Transport'; fields.reminderAmount.value='125.50';
api.select(school,two,'admin'); const draft=api.reminderDraft();
assert.equal(draft.student,api.studentKey(two));assert.match(draft.message,/Transport for Example B/);assert.match(draft.message,/125.5/);
assert.equal(api.outstanding(two),400);
school.feeNotices={notice:{student:draft.student,message:draft.message,created:'2026-01-01'}};
assert.equal(api.visibleNotices(school,'parent',one).length,0);
assert.equal(api.visibleNotices(school,'parent',two).length,1);
assert.equal(api.visibleNotices(school,'teacher',two).length,0);
assert.equal(api.visibleNotices(school,'admin',null).length,1);
school.announcements={a:{audience:'teacher',message:'Staff meeting'},b:{audience:'school',message:'School closed'}};
assert.equal(api.visibleNotices(school,'teacher',two).length,2);
assert.equal(api.visibleNotices(school,'parent',one).length,1);
assert.equal(api.visibleNotices(school,'parent',two).length,2);
api.select(school,one,'teacher');assert.equal(api.reminderDraft(),null);
api.enterPortal('superadmin');assert.equal(api.role(),'teacher');
assert.equal(api.reminderPhone('9876543210'),'919876543210');
console.log('Passed ledger amount, recipient identity, WhatsApp addressing, notice visibility and Founder entry checks.');
