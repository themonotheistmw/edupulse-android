'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const signature = "document.getElementById('formLogin').addEventListener('submit', async (e) => {";
const start = html.indexOf(signature);
const end = html.indexOf('\n      });', start + signature.length);
assert.ok(start > -1 && end > start);
const body = html.slice(start + signature.length, end);

function harness({ role = 'teacher', login = 'teacher.abmt01.mehraj@edupulse.app', school = 'ABMT-01' } = {}) {
  const fields = { loginSchoolCode: school, loginPasscode: '123456', loginTeacherName: login, loginAdmNo: '366' };
  const err = { textContent: '', classList: { add() {}, remove() {} } };
  const btn = { disabled: false, textContent: '', innerHTML: '' };
  const attempts = [];
  const context = {
    e: { preventDefault() {} }, selectedLoginRole: role,
    document: { getElementById: id => id === 'loginError' ? err : id === 'btnSignIn' ? btn : { value: fields[id] } },
    slugify: value => String(value).toLowerCase().replace(/[^a-z0-9]/g, ''),
    auth: {}, signInWithEmailAndPassword: async (_, email, password) => attempts.push({ email, password }),
    refreshIcons() {},
  };
  return { submit: () => vm.runInNewContext(`(async () => { ${body}\n })()`, context), attempts, err, btn };
}

test('Teacher screen cannot silently sign in with a Principal Auth email', async () => {
  const h = harness({ role: 'teacher', login: 'admin.abmt01.mehraj@edupulse.app' });
  await h.submit();
  assert.equal(h.attempts.length, 0);
  assert.match(h.err.textContent, /This is a admin login.*matching role/);
});

test('Principal screen cannot silently sign in with a Teacher Auth email', async () => {
  const h = harness({ role: 'admin' });
  await h.submit();
  assert.equal(h.attempts.length, 0);
  assert.match(h.err.textContent, /This is a teacher login/);
});

test('Login from the wrong school code stops before Firebase Authentication', async () => {
  const h = harness({ role: 'teacher', login: 'teacher.other03.mehraj@edupulse.app' });
  await h.submit();
  assert.equal(h.attempts.length, 0);
  assert.match(h.err.textContent, /different School Code/);
});

test('Matching staff Auth email still signs in normally', async () => {
  const h = harness();
  await h.submit();
  assert.equal(h.attempts.length, 1);
  assert.equal(h.attempts[0].email, 'teacher.abmt01.mehraj@edupulse.app');
  assert.equal(h.btn.disabled, false);
});

test('Plain staff username remains compatible with derived login identity', async () => {
  const h = harness({ role: 'teacher', login: 'Mehraj Wani' });
  await h.submit();
  assert.equal(h.attempts.length, 1);
  assert.equal(h.attempts[0].email, 'teacher.abmt01.mehrajwani@edupulse.app');
});
