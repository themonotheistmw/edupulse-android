'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function renderTeacherHome(main) {');
const end = html.indexOf('    function renderStudents(main) {', start);
assert.ok(start > -1 && end > start);

function harness(options = {}) {
  const state = {
    role: 'teacher', displayName: 'Teacher', user: { uid: 'teacher-1' }, schoolId: 'ABMT-01',
    school: { name: 'School', staffCheckins: {}, timetable: {} }, teacherSubView: 'gps',
    gpsPunchPending: false, connected: options.connected ?? true,
  };
  let buttonClick, success, error;
  const statuses = [], messages = [], saves = [];
  let requests = 0;
  const button = {
    disabled: false, textContent: '',
    attributes: {},
    addEventListener: (_event, callback) => { buttonClick = callback; },
    setAttribute: (key, value) => { button.attributes[key] = value; },
    removeAttribute: (key) => { delete button.attributes[key]; },
  };
  const context = {
    state, CLASSES: ['3rd'], main: { innerHTML: '', querySelectorAll: () => [] },
    toArr: (items) => Object.values(items || {}),
    todayIST: () => '2026-11-30', timeIST: () => '12:00 IST',
    checkinDisplayDate: () => '', checkinDisplayTime: () => '', esc: (v) => String(v ?? ''),
    document: { getElementById: (id) => id === 'btnGpsPunch' ? button : null },
    navigator: { geolocation: { getCurrentPosition: (onSuccess, onError) => {
      requests++;
      if (options.throwAtRequest) throw Error('Location unavailable');
      success = onSuccess; error = onError;
    } } },
    db: {}, ref: (_db, resource) => resource, serverTimestamp: () => 100,
    set: async (resource, record) => { saves.push({ resource, record }); if (options.rejectSave) throw Error('Permission denied'); },
    showToast: (message, level) => messages.push({ message, level }),
    setSyncPill: (mode) => statuses.push(mode),
  };
  vm.runInNewContext(html.slice(start, end) + '\nrenderTeacherHome(main)', context);
  return {
    state, button, statuses, messages, saves, click: () => buttonClick(),
    success: () => success({ coords: { accuracy: 12, latitude: 34.1, longitude: 74.8 } }),
    error: () => error(), requests: () => requests,
  };
}

test('GPS success exits Syncing and prevents repeated taps while pending', async () => {
  const h = harness();
  h.click();
  h.click();
  assert.equal(h.requests(), 1);
  assert.equal(h.state.gpsPunchPending, true);
  assert.equal(h.button.disabled, true);
  assert.equal(h.statuses.at(-1), 'syncing');
  await h.success();
  assert.equal(h.saves.length, 1);
  assert.equal(h.button.disabled, false);
  assert.equal(h.state.gpsPunchPending, false);
  assert.equal(h.statuses.at(-1), 'connected');
});

test('GPS permission denial restores offline status and enables retry', () => {
  const h = harness({ connected: false });
  h.click(); h.error();
  assert.equal(h.statuses.at(-1), 'offline');
  assert.equal(h.button.disabled, false);
  assert.equal(h.state.gpsPunchPending, false);
  h.click();
  assert.equal(h.requests(), 2);
});

test('Failed Firebase save restores Live and reports the failure', async () => {
  const h = harness({ rejectSave: true });
  h.click(); await h.success();
  assert.equal(h.statuses.at(-1), 'connected');
  assert.equal(h.button.disabled, false);
  assert.ok(h.messages.some((entry) => /Permission denied/.test(entry.message)));
});

test('Synchronous GPS API errors also leave the button usable', () => {
  const h = harness({ throwAtRequest: true });
  h.click();
  assert.equal(h.statuses.at(-1), 'connected');
  assert.equal(h.button.disabled, false);
  assert.equal(h.state.gpsPunchPending, false);
  assert.ok(h.messages.some((entry) => /GPS request could not start/.test(entry.message)));
});
