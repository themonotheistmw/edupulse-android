'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const toArr = (data) => Object.entries(data || {}).map(([key, value]) => ({ ...value, _key: key }));

function moduleSource(name, following) {
  const start = html.indexOf(`    function ${name}(`);
  const end = html.indexOf(`    function ${following}(`, start);
  assert.ok(start >= 0 && end > start);
  return html.slice(start, end);
}

function routeSession({ localAssigned = false, remoteAssigned = false, confirm = true } = {}) {
  const notices = [], prompts = [], deleted = [];
  const state = {
    role: 'admin', schoolId: 'ABMT-01',
    school: {
      transport: { bus1: { routeName: 'Bus 1', driverName: 'Driver', vehicleNo: 'A', driverPhone: '123', stops: '' } },
      students: localAssigned ? { student: { routeId: 'bus1', name: 'Student', status: 'Active' } } : {},
    },
  };
  let deleteRoute;
  const button = { dataset: { delRt: 'bus1' }, addEventListener: (_event, callback) => { deleteRoute = callback; } };
  const main = { innerHTML: '', querySelectorAll: (selector) => selector === '[data-del-rt]' ? [button] : [] };
  const context = {
    main, state, toArr, esc: (value) => String(value ?? ''), todayIST: () => '2026-11-30',
    bindBackCampus() {}, document: { getElementById: () => null },
    showToast: (msg) => notices.push(msg),
    window: { confirm: (message) => { prompts.push(message); return confirm; } },
    db: {}, ref: (_db, route) => route,
    get: async () => ({ val: () => remoteAssigned ? { student: { routeId: 'bus1' } } : {} }),
    remove: async (resource) => deleted.push(resource),
  };
  vm.runInNewContext(moduleSource('renderTransportModule', 'renderLibraryModule') + "\nrenderTransportModule(main, '')", context);
  return { run: () => deleteRoute(), notices, prompts, deleted };
}

function ptmSession({ booked = false, confirm = true, newlyBooked = false } = {}) {
  const notices = [], prompts = [], deleted = [];
  const state = {
    role: 'admin', schoolId: 'ABMT-01', displayName: 'Principal',
    school: {
      ptmSlots: { slot1: { className: '3rd', date: '2026-12-01', teacherName: 'Teacher', timeRange: '10:00', ...(booked ? { bookedByStudentId: 'child1' } : {}) } },
      gatePasses: {}, students: {},
    },
  };
  let deleteSlot;
  const button = { dataset: { delPtm: 'slot1' }, addEventListener: (_event, callback) => { deleteSlot = callback; } };
  const main = { innerHTML: '', querySelectorAll: (selector) => selector === '[data-del-ptm]' ? [button] : [] };
  const context = {
    main, state, toArr, CLASSES: ['3rd'],
    esc: (value) => String(value ?? ''), todayIST: () => '2026-11-30',
    bindBackCampus() {}, document: { getElementById: () => null },
    showToast: (message) => notices.push(message),
    window: { confirm: (message) => { prompts.push(message); return confirm; } },
    db: {}, ref: (_db, resource) => resource,
    runTransaction: async (resource, callback) => {
      const proposed = callback(newlyBooked ? { bookedByStudentId: 'child1' } : { className: '3rd' });
      if (proposed === null) { deleted.push(resource); return { committed: true }; }
      return { committed: false };
    },
  };
  vm.runInNewContext(moduleSource('renderPtmGateModule', 'renderExpensesModule') + "\nrenderPtmGateModule(main, '', true)", context);
  return { run: () => deleteSlot(), notices, prompts, deleted };
}

test('Transport route cannot be deleted while locally assigned to a student', async () => {
  const h = routeSession({ localAssigned: true });
  await h.run();
  assert.equal(h.deleted.length, 0);
  assert.equal(h.prompts.length, 0);
  assert.match(h.notices[0], /Reassign/);
});

test('Transport route rechecks current students before deleting', async () => {
  const stale = routeSession({ remoteAssigned: true });
  await stale.run();
  assert.equal(stale.deleted.length, 0);
  assert.match(stale.notices[0], /now assigned/);
  const safe = routeSession();
  await safe.run();
  assert.equal(safe.deleted.length, 1);
});

test('Cancel preserves an otherwise unassigned route', async () => {
  const h = routeSession({ confirm: false });
  await h.run();
  assert.equal(h.deleted.length, 0);
});

test('Booked PTM slots cannot be deleted; unbooked slots require confirmation', async () => {
  const booked = ptmSession({ booked: true });
  await booked.run();
  assert.equal(booked.prompts.length, 0);
  assert.equal(booked.deleted.length, 0);
  const canceled = ptmSession({ confirm: false });
  await canceled.run();
  assert.equal(canceled.deleted.length, 0);
});

test('PTM deletion transaction aborts when a parent books during deletion', async () => {
  const concurrent = ptmSession({ newlyBooked: true });
  await concurrent.run();
  assert.equal(concurrent.deleted.length, 0);
  assert.match(concurrent.notices[0], /No records removed/);
  const empty = ptmSession();
  await empty.run();
  assert.equal(empty.deleted.length, 1);
});
