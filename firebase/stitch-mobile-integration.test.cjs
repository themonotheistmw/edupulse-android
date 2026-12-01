'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const school = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/index.html'), 'utf8');
const founder = fs.readFileSync(path.join(__dirname, '../founder/web/index.html'), 'utf8');

test('both Android WebView editions size dialogs against the visual viewport', () => {
  for (const html of [school, founder]) {
    assert.match(html, /max-height: calc\(var\(--ep-visual-height, 100dvh\) - 1rem\)/);
    assert.match(html, /window\.visualViewport\.addEventListener\('resize', updateVisibleHeight\)/);
    assert.match(html, /\[role="dialog"\]\[id\^="modal"\] :is\(button, input, select, textarea\) \{ font-size: max\(16px, 1rem\); \}/);
    const snippet = html.match(/<script>\s*\/\/ Android keyboards reduce[\s\S]*?<\/script>/);
    assert.ok(snippet);
    const styles = {};
    let onResize;
    const context = {
      window: { visualViewport: { height: 392, addEventListener: (name, fn) => { if (name === 'resize') onResize = fn; } } },
      document: { documentElement: { style: { setProperty: (key, value) => { styles[key] = value; } } } }
    };
    vm.runInNewContext(snippet[0].replace(/^<script>|<\/script>$/g, ''), context);
    assert.equal(styles['--ep-visual-height'], '392px');
    context.window.visualViewport.height = 270;
    onResize();
    assert.equal(styles['--ep-visual-height'], '270px');
  }
});

test('login roles are all preserved and selected state is accessible', () => {
  for (const role of ['admin', 'accountant', 'teacher', 'parent']) {
    assert.match(school, new RegExp(`data-login-role="${role}"`));
  }
  assert.match(school, /btn\.setAttribute\('aria-pressed', String\(active\)\)/);
  assert.match(school, /updateLoginRole\('admin'\); \/\/ Initialize the visible name field/);
});

test('print sheet is isolated without importing fictional Stitch records', () => {
  assert.match(school, /#loginScreen, #appShell, #appHeader, #bottomNav, #toastContainer \{ display: none !important; \}/);
  assert.match(school, /#printCard \{ width: 100% !important; overflow: visible !important; \}/);
  for (const html of [school, founder]) {
    assert.doesNotMatch(html, /sample\.admin@edupulse\.pk|LHR-042|City Campus • Lahore/);
  }
});
