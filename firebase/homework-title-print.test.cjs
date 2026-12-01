'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const school = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/index.html'), 'utf8');

test('teacher, parent and image paths preserve optional homework title', () => {
  assert.match(school, /id="dTitle" type="text" maxlength="120"/);
  assert.match(school, /title: titleInput\.value\.trim\(\)/);
  assert.match(school, /d\.title \? `<p class="text-sm font-bold">/);
  assert.match(school, /ctx\.fillText\(String\(d\.title\), 106, y \+ 80, 870\)/);
  assert.match(school, /Use Print Classwork for the complete list/);
});

test('complete print sheet handles legacy entries and escapes student-facing text', () => {
  const start = school.indexOf('    function printDiaryEntries(entries) {');
  const end = school.indexOf('    function shareDiaryPng(entries) {', start);
  assert.ok(start >= 0 && end > start);
  const body = { innerHTML: '' };
  let opened = '';
  const state = { school: { name: 'Test School' }, diaryClass: '8th', diaryDate: '2026-12-01' };
  const context = {
    state, document: { getElementById: () => body },
    esc: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    openModal: id => { opened = id; }, showToast: () => { throw Error('Unexpected toast'); }
  };
  vm.runInNewContext(school.slice(start, end), context);
  context.printDiaryEntries([
    {subject: 'Science', title: 'Photosynthesis', classwork: 'Read chapter', homework: 'Draw diagram'},
    {subject: 'English', classwork: 'Grammar', homework: '<script>alert(1)</script>'}
  ]);
  assert.equal(opened, 'modalDoc');
  assert.match(body.innerHTML, /Photosynthesis/);
  assert.match(body.innerHTML, /Read chapter/);
  assert.match(body.innerHTML, /&lt;script&gt;/);
  assert.doesNotMatch(body.innerHTML, /<script>alert/);
  assert.match(state.lastDocText, /English/);
});
