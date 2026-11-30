'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const schoolHtml = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/index.html'), 'utf8');
const founderHtml = fs.readFileSync(path.join(__dirname, '..', 'founder/web/index.html'), 'utf8');

function extract(html, start, end) {
  const a = html.indexOf(start);
  const b = html.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `Could not extract ${start}`);
  return html.slice(a, b);
}

function modal(id) {
  const classes = new Set(['hidden']);
  const focusTarget = { isConnected: true, focus() { this.focused = true; }, getClientRects: () => [1] };
  return {
    id, classes, focusTarget,
    classList: {
      contains: c => classes.has(c),
      add: c => classes.add(c),
      remove: c => classes.delete(c)
    },
    querySelector: () => focusTarget,
    querySelectorAll: () => [focusTarget],
    contains: target => target === focusTarget
  };
}

function harness(html, founder = false) {
  const ids = founder
    ? ['modalConfirm', 'modalPayment', 'modalStudent', 'sidebarBackdrop', 'sidebar', 'recordEditor']
    : ['modalDoc', 'modalCert', 'modalVoid', 'modalPay', 'modalStudent', 'modalBulkFee',
      'modalBillMonth', 'modalHolidays', 'modalPromote', 'modalClassTeachers'];
  const elements = Object.fromEntries(ids.map(id => [id, modal(id)]));
  const handlers = {};
  const priorFocus = {isConnected:true, focus() { this.focused = true; }};
  const document = {
    activeElement: priorFocus,
    getElementById: id => elements[id] || null,
    addEventListener: (name, callback) => { handlers[name] = callback; },
    querySelectorAll: selector => selector.includes('dialog') ?
      Object.values(elements).filter(el => el.id.startsWith('modal')) : []
  };
  const state = founder ? {activeTab:'roles', confirmCb:() => {}} : {activeTab:'attendance'};
  let renders = 0;
  const window = {lucide:{createIcons() {}}};
  const context = {state, document, window, Map, refreshIcons:() => {}, renderApp:() => {renders++;},
    renderActiveView:() => {renders++;}};
  const source = founder
    ? extract(html, '    const modalReturnFocus = new Map();', '    function confirmAction(')
    : extract(html, '    const modalReturnFocus = new Map();', '    let appSheetTimer = null;');
  vm.runInNewContext(source, context);
  return {elements, state, window, handlers, context, priorFocus, renders:() => renders};
}

test('Every School modal is a labeled screen-reader dialog with a dismissible X button', () => {
  const ids = ['modalStudent','modalPay','modalDoc','modalBulkFee','modalBillMonth',
    'modalVoid','modalCert','modalHolidays','modalPromote','modalClassTeachers'];
  for (const id of ids) {
    assert.match(schoolHtml, new RegExp(`<div id="${id}"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-(?:label|labelledby)="`));
    if (id !== 'modalDoc') assert.match(schoolHtml, new RegExp(`data-close="${id}" aria-label="`));
  }
  for (const id of ['certType','certConduct','certSession','certReason']) {
    assert.match(schoolHtml, new RegExp(`<label for="${id}"`));
  }
});

test('Android Back closes all ten School overlays before navigating to Home', () => {
  const h = harness(schoolHtml);
  for (const id of Object.keys(h.elements)) {
    h.elements[id].classes.delete('hidden');
    assert.equal(h.window.handleAndroidBack(), true, `Back should close ${id}`);
    assert.equal(h.elements[id].classes.has('hidden'), true, id);
  }
  assert.equal(h.window.handleAndroidBack(), true);
  assert.equal(h.state.activeTab, 'home');
  assert.equal(h.renders(), 1);
  assert.equal(h.window.handleAndroidBack(), false);
});

test('School Escape and modal close restore keyboard focus', () => {
  const h = harness(schoolHtml);
  h.context.openModal('modalStudent');
  assert.equal(h.elements.modalStudent.focusTarget.focused, true);
  h.context.document.activeElement = h.elements.modalStudent.focusTarget;
  h.context.openModal('modalStudent'); // Reopening must not lose the original focus target.
  let prevented = false;
  h.handlers.keydown({key:'Escape', preventDefault() { prevented = true; }});
  assert.equal(prevented, true);
  assert.equal(h.elements.modalStudent.classes.has('hidden'), true);
  assert.equal(h.priorFocus.focused, true);
});

test('Founder Back closes editor, confirmation, mobile sidebar and then returns to overview', () => {
  const h = harness(founderHtml, true);
  h.elements.recordEditor.open = true;
  h.elements.recordEditor.close = function () { this.open = false; };
  assert.equal(h.window.handleAndroidBack(), true);
  assert.equal(h.elements.recordEditor.open, false);
  h.elements.modalConfirm.classes.delete('hidden');
  assert.equal(h.window.handleAndroidBack(), true);
  assert.equal(h.state.confirmCb, null);
  h.elements.sidebarBackdrop.classes.delete('hidden');
  assert.equal(h.window.handleAndroidBack(), true);
  assert.equal(h.elements.sidebarBackdrop.classes.has('hidden'), true);
  assert.equal(h.window.handleAndroidBack(), true);
  assert.equal(h.state.activeTab, 'overview');
  assert.equal(h.renders(), 1);
  assert.equal(h.window.handleAndroidBack(), false);
});

test('Founder Escape closes payment form and restores focus without navigating', () => {
  const h = harness(founderHtml, true);
  h.context.openModal('modalPayment');
  let prevented = false;
  h.handlers.keydown({key:'Escape',preventDefault() { prevented = true; }});
  assert.equal(prevented, true);
  assert.equal(h.elements.modalPayment.classes.has('hidden'), true);
  assert.equal(h.priorFocus.focused, true);
  assert.equal(h.state.activeTab, 'roles');
});

test('Visible custom dialogs keep Tab focus within the dialog', () => {
  for (const [html, founder] of [[schoolHtml,false],[founderHtml,true]]) {
    const h = harness(html, founder);
    const id = founder ? 'modalPayment' : 'modalPay';
    const dialog = h.elements[id];
    dialog.classes.delete('hidden');
    const first = dialog.focusTarget;
    const last = {focus() { this.focused = true; },getClientRects:() => [1]};
    dialog.querySelectorAll = () => [first,last];
    dialog.contains = node => node === first || node === last;
    h.context.document.activeElement = last;
    let prevented = false;
    h.handlers.keydown({key:'Tab',shiftKey:false,preventDefault() { prevented = true; }});
    assert.equal(prevented, true);
    assert.equal(first.focused, true);
  }
});
