'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'founder/web/index.html'), 'utf8');
const start = html.indexOf('    async function writeAudit(');
const end = html.indexOf('    // ===================== REAL-TIME SUBSCRIPTIONS', start);
assert.ok(start > -1 && end > start);

function harness(fail) {
  let syncs = 0, writes = 0;
  const warnings = [];
  const ctx = {
    state:{user:{uid:'founder-uid',email:'founder@example.invalid'}}, db:{}, serverTimestamp:() => 123,
    ref:(_db, path) => path,
    push:async () => { writes++; if (fail) throw Error('database unavailable'); },
    showSyncError:message => warnings.push(message),
    scheduleAutoSheetSync:() => { syncs++; }
  };
  vm.runInNewContext(html.slice(start,end),ctx);
  return {write:ctx.writeAudit, warnings, syncs:() => syncs, writes:() => writes};
}

test('Founder revocation uses strict auditing and reports a failed audit after access is revoked', () => {
  assert.match(html, /writeAudit\(before\.schoolId, 'REVOKE_LOGIN', uid, \{ role:before\.role \}, true\)/);
  assert.match(html, /Access revoked, but the audit record could not be saved/);
});

test('Strict audit errors propagate so sensitive actions cannot claim complete audit success', async () => {
  const h = harness(true);
  await assert.rejects(h.write('ABMT-01','REVOKE_LOGIN','uid-1',{},true),/database unavailable/);
  assert.equal(h.writes(),1);
  assert.equal(h.syncs(),1);
  assert.equal(h.warnings.length,0);
});

test('Default audit failure warns that the underlying school change may have succeeded', async () => {
  const h = harness(true);
  await h.write('ABMT-01','UPDATE_STUDENT','student-1');
  assert.match(h.warnings[0],/change may have been saved, but its audit entry could not be recorded/);
  assert.equal(h.syncs(),1);
});

test('Successful audit creates no warning and schedules downstream sync', async () => {
  const h = harness(false);
  await h.write('ABMT-01','EDIT_STAFF_ACCESS','uid-1',{},true);
  assert.equal(h.warnings.length,0);
  assert.equal(h.writes(),1);
  assert.equal(h.syncs(),1);
});
