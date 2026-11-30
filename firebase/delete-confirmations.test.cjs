'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const targets = [
  ['hol', 'delHol', '/holidays/example'],
  ['ds', 'delDs', '/examDatesheet/example'],
  ['rt', 'delRt', '/transport/example'],
  ['ptm', 'delPtm', '/ptmSlots/example'],
  ['d', 'delD', '/diaries/example'],
];

function invoke(key, datasetKey, allow) {
  const selector = `[data-del-${key}]`;
  const start = html.indexOf(`querySelectorAll('${selector}')`);
  assert.ok(start > -1, `Delete handler missing: ${selector}`);
  const begin = html.indexOf("addEventListener('click', async () => {", start);
  const end = html.indexOf('\n      }));', begin);
  assert.ok(begin > start && end > begin, `Delete callback missing: ${selector}`);
  const callback = html.slice(begin + "addEventListener('click', async () => {".length, end);
  const deleted = [], prompts = [];
  const context = {
    window: { confirm: (message) => { prompts.push(message); return allow; } },
    b: { dataset: { [datasetKey]: 'example' } },
    db: {}, state: { schoolId: 'ABMT-01' },
    ref: (_db, keyPath) => keyPath,
    remove: async (keyPath) => deleted.push(keyPath),
    writeAudit: async () => {}, showToast: () => {},
  };
  const pending = vm.runInNewContext(`(async () => { ${callback}\n })()`, context);
  return pending.then(() => ({ deleted, prompts }));
}

for (const [key, datasetKey, expectedPath] of targets) {
  test(`${key}: Cancel leaves the record untouched; confirmation permits deletion`, async () => {
    const canceled = await invoke(key, datasetKey, false);
    assert.equal(canceled.prompts.length, 1);
    assert.equal(canceled.deleted.length, 0);
    const accepted = await invoke(key, datasetKey, true);
    assert.equal(accepted.prompts.length, 1);
    assert.equal(accepted.deleted.length, 1);
    assert.ok(accepted.deleted[0].endsWith(expectedPath));
  });
}
