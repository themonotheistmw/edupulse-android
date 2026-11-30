'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function subscribeSchool() {');
const end = html.indexOf('    // ===================== NAVIGATION CONFIG', start);
assert.ok(start >= 0 && end > start);

function makeSession() {
  const listeners = [];
  const status = [];
  const warnings = [];
  const syncReadErrors = new Set();
  const state = {
    role: 'parent', user: { uid: 'parent-1' }, schoolId: 'ABMT-01', studentId: 'child-1',
    school: {}, unsubs: [], connected: true,
  };
  const makeRef = (location) => ({
    location,
    orderByChild: (key) => ({ equalTo: (value) => makeRef(`${location}?${key}=${value}`) }),
  });
  const context = {
    state, db: {}, founderWorkspace: false, syncReadErrors,
    clearUnsubs() { state.unsubs = []; syncReadErrors.clear(); },
    ref: (_db, location) => makeRef(location),
    onValue(source, success, error) {
      const item = { location: source.location, success, error };
      listeners.push(item);
      return () => {};
    },
    setSyncPill: (value) => status.push(value),
    showToast: (message, level) => warnings.push({ message, level }),
    scheduleLiveRender() {}, renderHolidayModalList() {},
  };
  vm.runInNewContext(html.slice(start, end) + '\nsubscribeSchool()', context);
  const get = (part) => {
    const item = listeners.find((l) => l.location.includes(part));
    assert.ok(item, `Missing listener: ${part}`);
    assert.equal(typeof item.error, 'function', `Missing cancel callback: ${part}`);
    return item;
  };
  return { get, state, status, warnings, syncReadErrors, listeners };
}

test('parent-owned attendance read failures show Partial sync and recover on success', () => {
  const session = makeSession();
  const attendance = session.get('/attendanceByStudent/child-1');
  attendance.error(new Error('PERMISSION_DENIED'));
  assert.ok(session.syncReadErrors.has('parent attendance'));
  assert.equal(session.status.at(-1), 'connected');
  assert.match(session.warnings[0].message, /parent attendance/);
  attendance.success({ val: () => ({ '2026-11-30': 'Present' }) });
  assert.equal(session.syncReadErrors.size, 0);
  assert.equal(session.state.school.attendanceByStudent['child-1']['2026-11-30'], 'Present');
});

test('all direct parent-owned listeners and holidays handle read failures', () => {
  const session = makeSession();
  for (const item of ['holidays', 'bookedByStudentId=child-1', '/students/child-1',
    '/attendanceByStudent/child-1', '/homeworkDone/child-1', '/marks/child-1',
    '/payments/child-1', '/studentNotices/child-1', '/parentMessages/child-1',
    '/studentLeaves/child-1']) {
    session.get(item);
  }
  const profile = session.get('/students/child-1');
  profile.success({ val: () => ({ className: '1', routeId: 'bus-1' }) });
  for (const dynamic of ['className=1', 'availableClass=1', '/transport/bus-1']) {
    session.get(dynamic);
  }
  session.get('/transport/bus-1').error(new Error('PERMISSION_DENIED'));
  assert.ok(session.syncReadErrors.has('parent bus route'));
  profile.success({ val: () => ({ className: '1', routeId: 'bus-2' }) });
  assert.ok(!session.syncReadErrors.has('parent bus route'), 'A replaced route must not retain an old error');
});
