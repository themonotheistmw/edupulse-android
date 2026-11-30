'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
const start = html.indexOf("body.querySelectorAll('[data-del-tt]')");
const begin = html.indexOf("addEventListener('click', () => {", start);
const end = html.indexOf('\n      }));', begin);
assert.ok(start > -1 && begin > start && end > begin);
const body = html.slice(begin + "addEventListener('click', () => {".length, end);

function harness() {
  const confirmations = [], removed = [], audits = [];
  const context = {
    b: { dataset: { delTt: '3rd/Mon/P1' } },
    timetable: [{ _key: '3rd/Mon/P1', className: '3rd', subject: 'Science', day: 'Mon', period: 'P1' }],
    code: 'ABMT-01', db: {}, ref: (_, resource) => resource,
    confirmAction: (title, message, callback) => confirmations.push({ title, message, callback }),
    setSyncState() {}, remove: async (resource) => removed.push(resource),
    writeAudit: async (...args) => audits.push(args), showToast() {}, showSyncError: (message) => { throw Error(message); },
  };
  const click = () => vm.runInNewContext(`(() => { ${body}\n })()`, context);
  return { click, confirmations, removed, audits };
}

test('Founder timetable period is not removed before confirmation', () => {
  const h = harness();
  h.click();
  assert.equal(h.removed.length, 0);
  assert.equal(h.confirmations.length, 1);
  assert.equal(h.confirmations[0].title, 'Remove Timetable Period');
  assert.match(h.confirmations[0].message, /Science for Class 3rd \(Mon P1\).*cannot be undone/);
});

test('Confirmed timetable removal targets the exact period and records an audit', async () => {
  const h = harness();
  h.click();
  await h.confirmations[0].callback();
  assert.deepEqual(h.removed, ['schools_platform_v1/schools/ABMT-01/timetable/3rd/Mon/P1']);
  assert.equal(h.audits[0][1], 'DELETE_TIMETABLE');
});
