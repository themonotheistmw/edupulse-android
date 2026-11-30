'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
const start = html.indexOf("      document.getElementById('formAssignRole')?.addEventListener('submit', async (e) => {");
const end = html.indexOf("      root.querySelectorAll('[data-edit-staff-role]')", start);
assert.ok(start >= 0 && end > start);
const source = html.slice(start, end);

test('A second Founder login submission is rejected while the first unlocks the PIN vault', async () => {
  let submit, finishVault, prompts = 0, created = 0, audits = 0, resets = 0;
  const gate = new Promise(resolve => { finishVault = resolve; });
  const button = { dataset: {}, disabled: false, textContent: 'Create Login' };
  const fields = {
    roleSchool: { value: 'ABMT-01' }, roleType: { value: 'teacher' },
    roleIdentifier: { value: 'Mehraj' }, rolePasscode: { value: '12345678' },
    btnCreateLogin: button
  };
  const ctx = {
    document: { getElementById: id => id === 'formAssignRole'
      ? { addEventListener: (_, listener) => { submit = listener; } } : fields[id] },
    state: { user: { uid:'founder' }, connected:true, schools:{} },
    window: { confirm: () => { prompts++; return true; } },
    slugify: value => value.toLowerCase(),
    buildAuthEmail: () => 'teacher.abmt01.mehraj@edupulse.app',
    ensureFounderVault: () => gate,
    issueSchoolLogin: async () => { created++; return 'new-uid'; },
    storeIssuedLoginPasscode: async () => ({ saved:true }),
    writeAudit: async () => { audits++; },
    serverTimestamp: () => ({ '.sv':'timestamp' }),
    showToast: () => {}, setSyncState: () => {}, showSyncError: error => { throw Error(error); }
  };
  vm.runInNewContext(source, ctx);
  const event = { preventDefault() {}, target: { reset() { resets++; } } };
  const first = submit(event);
  const second = submit(event);
  assert.equal(button.dataset.issuing, 'true');
  assert.equal(prompts, 1);
  assert.equal(created, 0);
  finishVault(true);
  await Promise.all([first, second]);
  assert.equal(created, 1);
  assert.equal(audits, 1);
  assert.equal(resets, 1);
  assert.equal(button.disabled, false);
  assert.equal(button.dataset.issuing, undefined);
});

test('Vault cancellation releases the submission lock for a later attempt', async () => {
  let submit;
  const button = { dataset:{}, disabled:false, textContent:'Create Login' };
  const fields = { roleSchool:{value:'ABMT-01'}, roleType:{value:'teacher'},
    roleIdentifier:{value:'Mehraj'}, rolePasscode:{value:'123456'}, btnCreateLogin:button };
  const ctx = { document:{ getElementById:id=>id==='formAssignRole'?
      {addEventListener:(_,fn)=>{submit=fn;}}:fields[id]},
    state:{user:{uid:'founder'},connected:true,schools:{}},
    window:{confirm:()=>true}, slugify:value=>value.toLowerCase(),
    buildAuthEmail:()=> 'teacher.abmt01.mehraj@edupulse.app',
    ensureFounderVault:async()=>false,
    setSyncState:()=>{}, showToast:()=>{}, showSyncError:()=>{} };
  vm.runInNewContext(source,ctx);
  await submit({preventDefault(){},target:{reset(){}}});
  assert.equal(button.dataset.issuing, undefined);
  assert.equal(button.disabled, false);
});

test('Failed audit after account issuance reports the created UID and does not invite duplication', async () => {
  let submit, created = 0, resets = 0;
  const toasts = [];
  const button = {dataset:{},disabled:false,textContent:'Create Login'};
  const fields = {roleSchool:{value:'ABMT-01'},roleType:{value:'teacher'},
    roleIdentifier:{value:'Mehraj'},rolePasscode:{value:'123456'},btnCreateLogin:button};
  const ctx = {
    document:{getElementById:id=>id==='formAssignRole'
      ? {addEventListener:(_event,fn)=>{submit=fn;}} : fields[id]},
    state:{user:{uid:'founder'},connected:true,schools:{}},
    window:{confirm:()=>true}, slugify:value=>value.toLowerCase(),
    buildAuthEmail:()=> 'teacher.abmt01.mehraj@edupulse.app',
    ensureFounderVault:async()=>true, setSyncState:()=>{},
    serverTimestamp:()=>({'.sv':'timestamp'}),
    issueSchoolLogin:async()=>{created++;return 'new-uid';},
    storeIssuedLoginPasscode:async()=>({saved:true}),
    writeAudit:async()=>{throw Error('Audit unavailable');},
    showToast:message=>toasts.push(message),showSyncError:message=>{throw Error(message);}
  };
  vm.runInNewContext(source,ctx);
  await submit({preventDefault(){},target:{reset(){resets++;}}});
  assert.equal(created,1);
  assert.equal(resets,1);
  assert.ok(toasts.some(message=>message.includes('Login CREATED') && message.includes('new-uid')));
  assert.ok(!toasts.some(message=>message.includes('Founder session changed')));
});
