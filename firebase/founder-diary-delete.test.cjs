'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
const start = html.indexOf("body.querySelectorAll('[data-del-diary]')");
const begin = html.indexOf("addEventListener('click', () => {", start);
const end = html.indexOf('\n      }));', begin);
assert.ok(start > -1 && begin > start && end > begin);
const body = html.slice(begin + "addEventListener('click', () => {".length, end);

function harness() {
  const confirmations = [], deleted = [], audits = [];
  const context = {
    b: { dataset: { delDiary: 'diary01' } },
    diaries: [{ _key: 'diary01', subject: 'Math', className: '4th', date: '2026-11-30' }],
    code: 'ABMT-01', db: {}, ref: (_, resource) => resource,
    confirmAction: (title, message, callback) => confirmations.push({ title, message, callback }),
    setSyncState() {}, remove: async (resource) => deleted.push(resource),
    writeAudit: async (...args) => audits.push(args), showToast() {}, showSyncError: (message) => { throw Error(message); },
  };
  const click = () => vm.runInNewContext(`(() => { ${body}\n })()`, context);
  return { click, confirmations, deleted, audits };
}

test('Founder diary deletion waits for explicit confirmation with entry details', () => {
  const h = harness();
  h.click();
  assert.equal(h.deleted.length, 0);
  assert.equal(h.confirmations.length, 1);
  assert.equal(h.confirmations[0].title, 'Delete Diary Entry');
  assert.match(h.confirmations[0].message, /Math for Class 4th on 2026-11-30.*cannot be undone/);
});

test('Confirmed Founder diary deletion removes only the selected entry and audits it', async () => {
  const h = harness();
  h.click();
  await h.confirmations[0].callback();
  assert.deepEqual(h.deleted, ['schools_platform_v1/schools/ABMT-01/diaries/diary01']);
  assert.equal(h.audits[0][1], 'DELETE_DIARY');
});
