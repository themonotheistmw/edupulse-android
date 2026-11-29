'use strict';

// Offline permission/regression checks; Firebase Emulator verification is
// required separately before production security-rule deployment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'database.rules.json'), 'utf8')).rules;
const parentMessages = rules.schools_platform_v1.schools.$schoolId.parentMessages;
const messageRules = parentMessages.$studentId.$messageId;

class Snapshot {
  constructor(value) { this.value = value; }
  val() { return this.value == null ? null : this.value; }
  exists() { return this.value != null; }
  child(p) {
    const value = String(p).split('/').reduce((obj, key) => obj != null && typeof obj === 'object' ? obj[key] : undefined, this.value);
    return new Snapshot(value);
  }
  hasChild(key) { return this.child(key).exists(); }
  hasChildren(keys) { return keys.every(key => this.hasChild(key)); }
  isString() { return typeof this.value === 'string'; }
  isNumber() { return typeof this.value === 'number' && Number.isFinite(this.value); }
}

const root = new Snapshot({
  schools_platform_v1: { schools: { 'ABMT-01': { status: 'Active' } } },
  user_roles: {
    parentA: { schoolId: 'ABMT-01', role: 'parent', studentId: 'stu_A' },
    parentB: { schoolId: 'ABMT-01', role: 'parent', studentId: 'stu_B' },
    adminA: { schoolId: 'ABMT-01', role: 'admin' }
  },
  founders: { founderA: true }
});

const original = {
  id: 'pm_123', studentId: 'stu_A', studentName: 'Student A', admNo: '101', className: '3rd',
  category: 'Complaint', message: 'Please call us.', date: '2026-11-29', time: '12:00 IST',
  status: 'Open', createdAt: 1795953600000, sentBy: 'parentA'
};

function allowed(expression, {uid='parentA', before=null, after=original, studentId='stu_A', messageId='pm_123'} = {}) {
  return Boolean(vm.runInNewContext(expression, {
    auth: { uid }, root, data: new Snapshot(before), newData: new Snapshot(after),
    $schoolId: 'ABMT-01', $studentId: studentId, $messageId: messageId
  }));
}

test('parent access is restricted to creating a message in their own student path', () => {
  assert.equal(parentMessages.$studentId['.write'], undefined, 'Subtree writes must not be allowed to parents');
  assert.equal(allowed(messageRules['.write']), true);
  assert.equal(allowed(messageRules['.validate']), true);
  assert.equal(allowed(messageRules['.write'], {studentId:'stu_B'}), false);
  assert.equal(allowed(messageRules['.write'], {uid:'parentB'}), false);
  assert.equal(allowed(messageRules['.write'], {before:original}), false, 'Parent must not edit a submitted message');
  assert.equal(allowed(messageRules['.write'], {after:null}), false, 'Parent must not delete a message');
});

test('parent cannot forge a Principal reply, alter sender or redirect a message', () => {
  assert.equal(allowed(messageRules['.write'], {after:{...original,adminReply:'Fake Principal reply'}}), false);
  assert.equal(allowed(messageRules['.write'], {after:{...original,status:'Replied'}}), false);
  assert.equal(allowed(messageRules['.write'], {after:{...original,repliedBy:'adminA'}}), false);
  assert.equal(allowed(messageRules['.write'], {after:{...original,studentId:'stu_B'}}), false);
  assert.equal(allowed(messageRules['.write'], {after:{...original,sentBy:'adminA'}}), false);
  assert.equal(allowed(messageRules.$other['.validate'], {after:'Unexpected'}), false, 'Unexpected parent-message fields must be rejected');
  assert.equal(allowed(messageRules.$other['.validate'], {uid:'adminA',after:'Legacy field'}), true, 'Staff can maintain legacy fields');
  for(const [key,value] of Object.entries(original)) {
    assert.equal(allowed(messageRules[key]['.validate'], {after:value}), true, `Valid parent field ${key}`);
  }
  assert.equal(allowed(messageRules.adminReply['.validate'], {after:'Fake Principal reply'}), false);
});

test('authorized administrators can still reply to a valid existing parent message', () => {
  const reply = {...original, adminReply:'We will help.', status:'Replied', repliedAt:1795953700000, repliedBy:'adminA'};
  assert.equal(allowed(parentMessages['.write'], {uid:'adminA',before:original,after:reply}), true);
  assert.equal(allowed(messageRules['.validate'], {uid:'adminA',before:original,after:reply}), true);
  for(const key of ['adminReply','repliedAt','repliedBy','status']) {
    assert.equal(allowed(messageRules[key]['.validate'], {uid:'adminA',after:reply[key]}), true, `Staff reply field ${key}`);
  }
  assert.equal(allowed(messageRules.adminReply['.validate'], {uid:'founderA',after:'Founder reply'}), true);
});

test('Principal inbox routes by actual Firebase student/message keys, not embedded fields', () => {
  const html=fs.readFileSync(path.join(__dirname,'..','app','src','main','assets','index.html'),'utf8');
  const expression=html.match(/const msgs = ([^\n]+);/);
  assert.ok(expression, 'Principal inbox message flattening not found');
  const state={school:{parentMessages:{
    stu_A:{pm_123:{...original,_key:'forged_key',studentId:'stu_B'}},
    stu_B:{pm_123:{...original,studentId:'stu_A'}}
  }}};
  const messages=vm.runInNewContext(expression[1],{state});
  assert.equal(messages.length,2);
  assert.equal(messages[0]._key,'pm_123');
  assert.equal(messages[0].studentId,'stu_A');
  assert.equal(messages[1]._key,'pm_123');
  assert.equal(messages[1].studentId,'stu_B');
  assert.match(html,/btn\.parentElement\?\.querySelector\('\[data-reply-inp\]'\)/);
  assert.match(html,/parentMessages\/\$\{stuId\}\/\$\{msgId\}/);
  assert.match(html,/studentNotices\/\$\{stuId\}\/\$\{nid\}/);
});
