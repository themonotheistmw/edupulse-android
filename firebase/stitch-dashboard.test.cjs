'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const school = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/index.html'), 'utf8');

test('admin can discover all workflows with an accessible search and empty state', () => {
  assert.match(school, /<label for="adminToolSearch"/);
  assert.match(school, /<input id="adminToolSearch" type="search"/);
  assert.match(school, /<p id="adminToolEmpty"[^>]*role="status"/);
  assert.match(school, /tile\.classList\.toggle\('hidden', !match\)/);
  assert.match(school, /querySelector\('#adminToolEmpty'\)\.classList\.toggle\('hidden', visible !== 0\)/);
  assert.match(school, /\.admin-workflow-grid \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  for (const title of ['Fees & Billing', 'Attendance', 'Classwork & Diary', 'Staff & Parent Logins', 'Excel Report (.xlsx)']) {
    assert.ok(school.includes(title), `${title} should remain available`);
  }
});
