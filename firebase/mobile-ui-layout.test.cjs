const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const school = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/index.html'), 'utf8');
const founder = fs.readFileSync(path.join(__dirname, '../founder/web/index.html'), 'utf8');

test('School and Founder support dynamic viewport and mobile-safe content', () => {
  for (const app of [school, founder]) {
    assert.match(app, /viewport-fit=cover/);
    assert.match(app, /#loginScreen, #appShell \{ min-height: 100vh; min-height: 100dvh; \}/);
    assert.match(app, /#mainContent \{ min-width: 0; overflow-wrap: break-word; \}/);
  }
});

test('School login presents all four roles in a two-column mobile grid', () => {
  assert.match(school, /grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-100/);
  assert.equal([...school.matchAll(/data-login-role="/g)].length, 4);
  assert.match(school, /#loginScreen > div > div:first-child, #loginScreen form \{ padding: 1\.25rem; \}/);
});

test('School bottom navigation and icon controls have accessible tap areas', () => {
  assert.match(school, /#bottomNavItems \[data-nav\] \{ min-height: 52px; \}/);
  assert.match(school, /#bottomNavItems \[data-nav\] \{ flex: 1 1 0; min-width: 0;/);
  assert.match(school, /#appHeader button, #btnLoginTheme, \[role="dialog"\] \[data-close\] \{ min-width: 44px; min-height: 44px; \}/);
});

test('Attendance layout wraps controls and maintains 44px P/A/L buttons', () => {
  assert.match(school, /attendance-filters flex flex-wrap gap-2/);
  assert.match(school, /attendance-controls flex flex-wrap gap-1\.5/);
  assert.match(school, /attendance-entry bg-white/);
  assert.match(school, /attendance-actions flex items-center/);
  assert.match(school, /#mainContent \[data-att\] \{ width: 44px; height: 44px; \}/);
});

test('Small campus devices use single-column tiles', () => {
  assert.match(school, /@media \(max-width: 359px\)/);
  assert.match(school, /\.campus-tile-grid \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(school, /class="campus-tile-grid grid grid-cols-2 gap-2\.5"/);
});

test('Both app dialogs scroll within visible screen height', () => {
  for (const app of [school, founder]) {
    assert.match(app, /\[role="dialog"\]\[id\^="modal"\] \{ overflow-y: auto; overscroll-behavior: contain; \}/);
    assert.match(app, /max-height: calc\(100dvh - 2rem\); overflow-y: auto; overscroll-behavior: contain/);
  }
  assert.match(school, /#modalDoc > #printCard \{ max-height: none !important; overflow: visible !important; \}/);
});

test('Founder sidebar and native record dialog fit mobile viewport', () => {
  assert.match(founder, /#sidebar \{ height: 100vh; height: 100dvh; \}/);
  assert.match(founder, /#recordEditor \{ max-width: min\(26rem, calc\(100vw - 2rem\)\); max-height: calc\(100dvh - 2rem\); overflow-y: auto; \}/);
});

test('Founder preserves spoken sync status when text is compacted', () => {
  assert.match(founder, /#liveStatusText \{ position: absolute; width: 1px; height: 1px;/);
  assert.match(founder, /#liveStatusPill \{ padding: \.5rem; \}/);
});

test('Both apps provide visible keyboard focus and reduced-motion mode', () => {
  for (const app of [school, founder]) {
    assert.match(app, /:focus-visible \{ outline: 2px solid #D4AF37; outline-offset: 2px; \}/);
    assert.match(app, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(app, /animation-duration: \.01ms !important/);
    assert.match(app, /touch-action: manipulation/);
  }
});

test('Switching primary app tabs returns to the top', () => {
  for (const app of [school, founder]) assert.match(app, /window\.scrollTo\(0, 0\)/);
});

test('Admin name field initializes on first open and receipt printing hides the app shell', () => {
  assert.match(school, /updateLoginRole\('admin'\); \/\/ Initialize the visible name field/);
  assert.match(school, /\.no-print, #loginScreen, #appShell, #appHeader, #bottomNav, #toastContainer \{ display: none !important; \}/);
});
