'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function renderAttendance(main) {');
const end = html.indexOf('\n    const diaryDrafts', start);
assert.ok(start > -1 && end > start);
const source = html.slice(start, end);

test('Unauthorized attendance marking controls are rendered disabled, with Save remaining locked', () => {
  assert.match(source, /id="btnAllP"[^\n]*\$\{access\.allowed \? '' : 'disabled aria-disabled="true"'\}/);
  assert.match(source, /data-att="\$\{esc\(s\._key\)\}"[^\n]*\$\{access\.allowed \? '' : 'disabled aria-disabled="true"'\}/);
  assert.match(source, /id="btnSaveAtt"[^\n]*access\.allowed/);
});

for (const [selector, buttonId] of [["[data-att]", null], [null, 'btnAllP']]) {
  test(`${buttonId || selector} cannot change a draft after class access is revoked`, () => {
    const line = source.split('\n').find((s) => buttonId ? s.includes(`getElementById('${buttonId}')?.addEventListener('click'`) : s.includes("querySelectorAll('[data-att]')"));
    assert.ok(line, 'attendance handler must exist');
    const draft = {};
    const students = [{ _key: 'studentA' }];
    let click;
    const control = { dataset: { att: 'studentA', val: 'A' }, addEventListener: (_, cb) => { click = cb; } };
    const state = { attClass: '3rd', attDraft: draft };
    const context = {
      state, students, canTeacherAccessClass: () => ({ allowed: false }), renderAttendance: () => { throw Error('Unauthorized rerender'); },
      main: { querySelectorAll: () => [control] }, document: { getElementById: () => control },
    };
    vm.runInNewContext(line, context);
    click();
    assert.equal(Object.keys(draft).length, 0);
  });

  test(`${buttonId || selector} preserves authorized marking`, () => {
    const line = source.split('\n').find((s) => buttonId ? s.includes(`getElementById('${buttonId}')?.addEventListener('click'`) : s.includes("querySelectorAll('[data-att]')"));
    const draft = {};
    const control = { dataset: { att: 'studentA', val: 'A' }, addEventListener: (_, cb) => { control.click = cb; } };
    let rerenders = 0;
    const context = { state: { attClass: '3rd', attDraft: draft }, students: [{ _key: 'studentA' }], canTeacherAccessClass: () => ({ allowed: true }), renderAttendance: () => { rerenders++; }, main: { querySelectorAll: () => [control] }, document: { getElementById: () => control } };
    vm.runInNewContext(line, context);
    control.click();
    assert.equal(draft.studentA, buttonId ? 'P' : 'A');
    assert.equal(rerenders, 1);
  });
}
