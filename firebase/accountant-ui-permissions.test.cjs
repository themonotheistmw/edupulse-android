'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function renderFees(main) {');
const end = html.indexOf('    function shareReceiptPngWhatsApp(', start);
assert.ok(start >= 0 && end > start, 'Fee screen must exist');

function feeScreen(role, failNotice = false) {
  const handlers = {}, notices = [], messages = [], opened = [];
  const state = {
    role, user: { uid:'account-uid' }, schoolId:'ABMT-01',
    feeClass:'ALL', feeFilter:'ALL',
    school: {
      name:'Test School',
      students: { stuA: { name:'Student', className:'3rd', guardian:'Guardian', phone:'', feeBalance:120, monthlyFee:100 } },
      payments:{},
    },
  };
  const reminderButton = {
    dataset: { remind:'stuA' },
    addEventListener(event, callback) { handlers[event] = callback; },
  };
  const main = {
    innerHTML:'',
    querySelectorAll(selector) { return selector === '[data-remind]' ? [reminderButton] : []; },
  };
  const render = vm.runInNewContext(html.slice(start,end)+'\nrenderFees', {
    state, CLASSES:['3rd'],
    toArr:records=>Object.entries(records || {}).map(([key,value])=>({ _key:key,...value })),
    esc:value=>String(value ?? ''),
    formatINR:value=>'₹'+Number(value),
    document:{getElementById:()=>null},
    openModal:()=>{}, showToast:(text,type)=>messages.push({text,type}),
    db:{}, ref:(_db,key)=>key,
    set:async (key)=>{notices.push(key);if(failNotice)throw Error('Permission denied');},
    todayIST:()=> '2026-11-30',timeIST:()=> '09:00 IST',
    copyText:(text,notice)=>messages.push({text:notice,copied:text}),
    window:{open:url=>opened.push(url)},
  });
  render(main);
  return { main, notices, messages, opened, remind:()=>handlers.click() };
}

test('Accountant sees payment tools but not Principal-only class fee and monthly billing', async () => {
  const screen = feeScreen('accountant');
  assert.match(screen.main.innerHTML,/data-pay=/);
  assert.doesNotMatch(screen.main.innerHTML,/id="btnOpenBulkFee"/);
  assert.doesNotMatch(screen.main.innerHTML,/id="btnOpenBillMonth"/);
  assert.match(screen.main.innerHTML,/require the Principal/);
  await screen.remind();
  assert.equal(screen.notices.length,0,'Accountant must not attempt an unauthorized in-app notice');
  assert.ok(screen.messages.some(m=>m.text?.includes('No in-app notice was sent')));
});

test('Principal retains billing controls and can send private in-app fee notices', async () => {
  const screen = feeScreen('admin');
  assert.match(screen.main.innerHTML,/id="btnOpenBulkFee"/);
  assert.match(screen.main.innerHTML,/id="btnOpenBillMonth"/);
  await screen.remind();
  assert.equal(screen.notices.length,1);
  assert.match(screen.notices[0],/studentNotices\/stuA\/n_/);
  assert.ok(screen.messages.some(m=>m.text?.includes('In-app notice sent')));
});

test('failed Principal notice does not falsely report delivery', async () => {
  const screen = feeScreen('admin',true);
  await screen.remind();
  assert.ok(screen.messages.some(m=>m.text?.includes('could not be sent')));
  assert.ok(screen.messages.some(m=>m.text?.includes('No in-app notice was sent')));
  assert.ok(!screen.messages.some(m=>m.text?.includes('In-app notice sent;')));
});

test('direct bulk-fee and monthly-billing submissions remain role-guarded', () => {
  const bulk = html.slice(html.indexOf("document.getElementById('formBulkFee').addEventListener"),html.indexOf("document.getElementById('formBillMonth').addEventListener"));
  const month = html.slice(html.indexOf("document.getElementById('formBillMonth').addEventListener"));
  assert.match(bulk,/state\.role !== 'admin'/);
  assert.match(month,/state\.role !== 'admin'/);
});
