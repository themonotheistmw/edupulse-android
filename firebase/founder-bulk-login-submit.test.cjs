'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
const start = html.indexOf("      document.getElementById('btnBulkGen')?.addEventListener('click', async () => {");
const end = html.indexOf("      document.getElementById('btnPrintSlips')", start);
assert.ok(start >= 0 && end > start);
const source = html.slice(start, end);

function harness(vaultResult, failSave = false, failAudit = false) {
  let handler, releaseVault, issued = 0, saved = 0, copied = 0;
  const messages = [];
  const gate = new Promise(resolve => { releaseVault = resolve; });
  const button = { dataset:{}, disabled:false, textContent:'Generate Missing' };
  const status = { classList:{remove(){}}, textContent:'' };
  const fields = { bulkSchool:{value:'ABMT-01'}, bulkClass:{value:'ALL'},
    bulkStatusLine:status, btnBulkGen:button };
  const state = { user:{uid:'founder'}, connected:true, isBulkGenerating:false,
    schools:{'ABMT-01':{ students:{s1:{_key:'s1', admNo:'366', name:'Test', className:'8th', status:'Active'}} }},
    userRoles:{}, issuedPasscodes:{}, credentialVault:{ save:async()=>{saved++;if(failSave)throw Error('Vault unavailable');} } };
  const ctx = {
    document:{getElementById:id=>id==='btnBulkGen'?
      {addEventListener:(_type,fn)=>{handler=fn;},...button}:fields[id]},
    state, ensureFounderVault:()=>gate, toArray:obj=>Object.values(obj||{}),
    window:{prompt:()=>{copied++;}},
    admissionIndexKey:input=>String(input).toLowerCase(),
    crypto:{getRandomValues:array=>{array[0]=123456;return array;}},
    buildAuthEmail:()=> 'parent.abmt01.366@edupulse.app',
    reserveAdmissionNumber:async()=>{}, issueSchoolLogin:async()=>{issued++;return 'new-uid';},
    writeAudit:async()=>{if(failAudit)throw Error('Audit offline');},
    showToast:message=>messages.push(message), renderActiveView:()=>{},
    serverTimestamp:()=>({'.sv':'timestamp'})
  };
  vm.runInNewContext(source,ctx);
  return { state,button, run:()=>handler(), resolve:()=>releaseVault(vaultResult),
    counts:()=>({issued,saved,copied}),messages,status };
}

test('Repeated bulk Parent generation clicks share one pending vault unlock', async () => {
  const h = harness(true);
  const a = h.run();
  const b = h.run();
  assert.equal(h.button.dataset.bulkPending,'true');
  h.resolve();
  await Promise.all([a,b]);
  assert.deepEqual(h.counts(),{issued:1,saved:1,copied:0});
  assert.equal(h.button.dataset.bulkPending,undefined);
  assert.equal(h.state.isBulkGenerating,false);
});

test('Cancelled vault unlock releases bulk login lock', async () => {
  const h = harness(false);
  const a = h.run();
  h.resolve();
  await a;
  assert.equal(h.button.dataset.bulkPending,undefined);
  assert.deepEqual(h.counts(),{issued:0,saved:0,copied:0});
});

test('Bulk vault failure still counts the created parent login and exposes its PIN for copying', async () => {
  const h = harness(true,true);
  const job = h.run();
  h.resolve();
  await job;
  assert.deepEqual(h.counts(),{issued:1,saved:1,copied:1});
  assert.match(h.status.textContent,/Created 1 parent logins/);
  assert.match(h.status.textContent,/PIN vault save failed/);
  assert.equal(h.state.issuedPasscodes['new-uid'].passcode,'223456');
});

test('Bulk audit failure reports accounts already created instead of suggesting a retry', async () => {
  const h = harness(true,false,true);
  const job = h.run();
  h.resolve();
  await job;
  assert.equal(h.counts().issued,1);
  assert.match(h.status.textContent,/Created 1 parent logins/);
  assert.match(h.status.textContent,/Audit record could not be saved/);
});
