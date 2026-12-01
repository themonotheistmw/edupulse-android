'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'founder/web/index.html'), 'utf8');
const start = html.indexOf('    async function pushSchoolToGoogleSheet(');
const end = html.indexOf('    async function writeAudit(', start);
assert.ok(start > -1 && end > start);

function harness(shouldFail) {
  const errors = [], calls = [];
  const context = {
    toArray: () => [], founderTimetableRows: () => [],
    todayIST: () => '2026-12-01', timeIST: () => '12:00 IST',
    showSyncError: msg => errors.push(msg),
    fetch: async (url, options) => {
      calls.push({url,options});
      if (shouldFail) throw Error('network offline');
      return {type:'opaque',status:0};
    }
  };
  vm.runInNewContext(html.slice(start,end),context);
  const school = {name:'Example',students:{},timetable:{},staffCheckins:{},payments:{},attendance:{}};
  const cfg = {webhookUrl:'https://example.invalid/hook',secret:'private-test-key'};
  return {send:() => context.pushSchoolToGoogleSheet('TEST',school,cfg),errors,calls};
}

test('An opaque no-CORS response is reported only as requested, never confirmed delivered', async () => {
  const h = harness(false);
  const result = await h.send();
  assert.equal(result.requestSent,true);
  assert.equal(result.deliveryConfirmed,false);
  assert.equal(h.errors.length,0);
  assert.equal(h.calls[0].options.mode,'no-cors');
  assert.match(html,/Auto-sync enabled for \$\{code\}; delivery unconfirmed\. Check the destination sheet\./);
});

test('A network failure is visible without falsely claiming webhook delivery', async () => {
  const h = harness(true);
  const result = await h.send();
  assert.equal(result.requestSent,false);
  assert.equal(result.deliveryConfirmed,false);
  assert.match(h.errors[0],/webhook request failed for TEST: network offline/);
  assert.match(html,/initial webhook request failed/);
});
