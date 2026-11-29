'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
const start = html.indexOf('    function subscribeSchool() {');
const end = html.indexOf('    // ===================== NAVIGATION CONFIG', start);
assert.ok(start >= 0 && end > start, 'School subscription function must exist');

function subscriptionsFor(role) {
  const paths = [];
  const state = {
    role, user:{uid:'testUid'}, schoolId:'ABMT-01', studentId:'stuA',
    school:{}, unsubs:[], connected:false,
  };
  function makeRef(location) {
    return {
      location,
      orderByChild(field) {
        return { equalTo(value) { return makeRef(location + '?by=' + field + '&value=' + value); } };
      },
    };
  }
  const context = {
    state, db:{}, founderWorkspace:false,
    clearUnsubs() { state.unsubs=[]; },
    ref:(_db,location)=>makeRef(location),
    onValue:(source)=>{ paths.push(source.location); return ()=>{}; },
    syncReadErrors:new Set(), scheduleLiveRender() {},
    showToast() {}, setSyncPill() {}, renderApp() {},
  };
  vm.runInNewContext(html.slice(start,end)+'\nsubscribeSchool()', context);
  return paths.map(p=>p.replace('schools_platform_v1/schools/ABMT-01/',''));
}

test('Teacher subscribes to allowed school resources, never private staff or school-wide marks',()=>{
  const paths=subscriptionsFor('teacher');
  for(const required of ['students','timetable','attendance','staffCheckins','examDatesheet','libraryBooks','libraryIssues','ptmSlots']){
    assert.ok(paths.includes(required), 'missing '+required);
  }
  assert.ok(paths.some(p=>p.startsWith('staffLeaves?by=uid&value=testUid')));
  for(const blocked of ['marks','studentLeaves','staff','payroll','payments','studentNotices','billedMonths','expenses','ledgerEntries']){
    assert.ok(!paths.includes(blocked), 'forbidden Teacher listener '+blocked);
  }
});

test('Accountant subscribes to financial resources without unrelated teacher and admin data',()=>{
  const paths=subscriptionsFor('accountant');
  for(const required of ['students','timetable','examDatesheet','payroll','payments','expenses','ledgerEntries']){
    assert.ok(paths.includes(required), 'missing '+required);
  }
  for(const blocked of ['attendance','staffCheckins','studentLeaves','staffLeaves','staff','marks',
    'libraryBooks','libraryIssues','ptmSlots','studentNotices','billedMonths']){
    assert.ok(!paths.includes(blocked), 'forbidden Accountant listener '+blocked);
  }
});

test('Principal retains subscriptions needed for administration and finance',()=>{
  const paths=subscriptionsFor('admin');
  for(const required of ['students','attendance','marks','staffCheckins','studentLeaves','staffLeaves',
    'staff','payroll','libraryBooks','libraryIssues','ptmSlots','payments','studentNotices',
    'billedMonths','expenses','ledgerEntries','admissions','transport','gatePasses']){
    assert.ok(paths.includes(required), 'Principal missing '+required);
  }
});

test('Parent subscriptions remain limited to their own child where applicable',()=>{
  const paths=subscriptionsFor('parent');
  for(const required of ['students/stuA','marks/stuA','payments/stuA','studentNotices/stuA','studentLeaves/stuA']){
    assert.ok(paths.includes(required), 'Parent missing '+required);
  }
  for(const blocked of ['students','marks','payments','studentNotices','studentLeaves','staff','payroll']){
    assert.ok(!paths.includes(blocked), 'Parent received collection listener '+blocked);
  }
});
