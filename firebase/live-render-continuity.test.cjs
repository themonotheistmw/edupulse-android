'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = source.indexOf('    let liveRenderFramePending = false;');
const end = source.indexOf('    function clearUnsubs()', start);
assert.ok(start >= 0 && end > start, 'Live render scheduler must exist');

function harness() {
  const frames = [];
  const timers = [];
  const listeners = {};
  const form = {
    dataset: {},
    removeAttribute(name) { if (name === 'data-live-dirty') delete this.dataset.liveDirty; },
  };
  const view = {
    querySelector() { return form.dataset.liveDirty === 'true' ? form : null; },
    contains(node) { return node === form || node === editable; },
    addEventListener(name, cb) { listeners[name] = cb; },
  };
  const editable = { matches: () => true, closest: () => form };
  const document = { activeElement: null, getElementById: () => view };
  const state = { user: { uid:'teacher' } };
  let renders = 0;
  const api = vm.runInNewContext(source.slice(start, end) + '\n({ scheduleLiveRender, mainViewHasActiveEdits })', {
    document, state, renderApp: () => { renders++; },
    window: {
      requestAnimationFrame: cb => { frames.push(cb); },
      setTimeout: cb => { timers.push(cb); },
    },
  });
  return {
    api, form, editable, document, state, frames, timers, listeners,
    renders: () => renders,
    flushFrame() { assert.ok(frames.length, 'expected animation frame'); frames.shift()(); },
    flushTimer() { assert.ok(timers.length, 'expected timer'); timers.shift()(); },
  };
}

test('many Firebase callbacks produce only one screen redraw per frame', () => {
  const h = harness();
  h.api.scheduleLiveRender();
  h.api.scheduleLiveRender();
  h.api.scheduleLiveRender();
  assert.equal(h.frames.length, 1);
  h.flushFrame();
  assert.equal(h.renders(), 1);
});

test('unsaved form edits defer a Firebase redraw until a form reset', () => {
  const h = harness();
  h.listeners.input({ target: h.editable });
  assert.equal(h.form.dataset.liveDirty, 'true');
  h.api.scheduleLiveRender();
  h.flushFrame();
  assert.equal(h.renders(), 0);
  h.listeners.reset({ target: h.form });
  h.flushTimer();
  h.flushFrame();
  assert.equal(h.renders(), 1);
});

test('focused input is preserved and pending redraw resumes when focus leaves', () => {
  const h = harness();
  h.document.activeElement = h.editable;
  h.api.scheduleLiveRender();
  h.flushFrame();
  assert.equal(h.renders(), 0);
  h.document.activeElement = null;
  h.listeners.focusout();
  h.flushTimer();
  h.flushFrame();
  assert.equal(h.renders(), 1);
});

test('a pending frame does not redraw after the session ends', () => {
  const h = harness();
  h.api.scheduleLiveRender();
  h.state.user = null;
  h.flushFrame();
  assert.equal(h.renders(), 0);
});

test('live subscriptions use the scheduler and surface denied reads', () => {
  const part = source.slice(source.indexOf('    function subscribeSchool()'), source.indexOf('    // ===================== NAVIGATION CONFIG'));
  assert.doesNotMatch(part, /\brenderApp\(\)/);
  assert.match(part, /syncReadErrors\.add\(subPath\)/);
  assert.match(part, /Some school data could not load/);
  assert.match(source, /lbl\.textContent = 'Partial sync'/);
  assert.match(source, /lbl\.textContent = 'Live · editing'/);
  assert.match(source, /Updates waiting until you finish this entry/);
});
