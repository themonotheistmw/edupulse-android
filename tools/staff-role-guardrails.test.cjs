'use strict';

// Offline regression checks. These assert structure and naming, not full
// Firebase rule evaluation; run Emulator tests before any live deployment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { expectedRole } = require('./staff-login-identity.cjs');

test('legacy and named administrator addresses recover only in their school', () => {
  assert.equal(expectedRole('admin.abmt01@edupulse.app', 'ABMT-01'), 'admin');
  assert.equal(expectedRole('admin.abmt01.mehraj@edupulse.app', 'ABMT-01'), 'admin');
  assert.equal(expectedRole('ADMIN.ABMT01.MEHRAJ@EDUPULSE.APP', 'ABMT-01'), 'admin');
  assert.equal(expectedRole('admin.alamdar03.mehraj@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('admin.abmt01.mehraj.extra@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('admin.abmt01.mehraj@other.example', 'ABMT-01'), null);
});

test('teacher and accountant recovery reject parents and wrong schools', () => {
  assert.equal(expectedRole('teacher.abmt01.mehraj@edupulse.app', 'ABMT-01'), 'teacher');
  assert.equal(expectedRole('accountant.abmt01.mehraj@edupulse.app', 'ABMT-01'), 'accountant');
  assert.equal(expectedRole('parent.abmt01.366@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('teacher.alamdar03.mehraj@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('teacher.abmt01@edupulse.app', 'ABMT-01'), null);
});

test('audit entry schema binds author and claimed role to authentication', () => {
  const json = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase', 'database.rules.json'), 'utf8'));
  assert.equal(json.rules['.read'], false);
  assert.equal(json.rules['.write'], false);
  const audit = json.rules.schools_platform_v1.schools.$schoolId.auditLogs.$logId;
  assert.match(audit['.write'], /!data\.exists\(\)/);
  assert.match(audit['.write'], /newData\.exists\(\)/);
  assert.match(audit['.validate'], /child\('actorUid'\)\.val\(\) === auth\.uid/);
  assert.match(audit['.validate'], /child\('role'\)\.val\(\)/);
  assert.match(audit['.validate'], /child\('recordedAt'\)\.isNumber\(\)/);
});

test('staff check-in rules enforce ownership but preserve same-user updates', () => {
  const json = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase', 'database.rules.json'), 'utf8'));
  const checkin = json.rules.schools_platform_v1.schools.$schoolId.staffCheckins.$checkinId;
  assert.match(checkin['.write'], /data\.child\('uid'\)\.val\(\) === auth\.uid/);
  assert.match(checkin['.write'], /!data\.exists\(\) \|\|/);
  assert.match(checkin['.validate'], /child\('uid'\)\.val\(\) === auth\.uid/);
  assert.match(checkin['.validate'], /\$checkinId === 'sc_'/);
  assert.match(checkin['.validate'], /child\('date'\)\.isString\(\)/);
});

test('Founder login issuance preflights role authorization', () => {
  const founder = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
  assert.match(founder, /Founder verification failed\. No Authentication account was created/);
  assert.match(founder, /Enter a numeric PIN containing 6/);
});

test('Founder manual PIN and existing-account recovery', async () => {
  const html = fs.readFileSync(path.join(__dirname,'..','founder','web','index.html'),'utf8');
  const pinPattern = html.match(/if \(!schoolId \|\| !(\/[^\n]+?\/)\.test\(passcode\)\)/)[1];
  const vm = require('node:vm');
  const valid = vm.runInNewContext(pinPattern);
  assert.ok(valid.test('123456') && valid.test('123456789012'));
  assert.ok(!valid.test('12345') && !valid.test('abcdef'));
  const email = 'teacher.a.sample@edupulse.app';
  const record = {schoolId:'A',role:'teacher',displayName:'Sample',loginEmail:email};
  let row = null, verified = false, allow = true, writes = 0;
  const code = html.slice(html.indexOf('function founderSession('),html.indexOf('async function ensureFounderVault('));
  const auth = {currentUser:{uid:'other'}};
  const issue = vm.runInNewContext(code+';issueSchoolLogin', {
    state:{user:{uid:'owner'},credentialSession:1}, auth, db:{}, firebaseConfig:{apiKey:'test'},
    ref:(_,p)=>p, get:async p=>({val:()=>p==='founders/owner' ? true : row}),
    window:{confirm:()=>allow},
    runTransaction:async (_,fn)=>{const next=fn(row); if(next){row=next;writes++;} return {committed:!!next};},
    fetch:async url=>url.includes('signUp') ? {ok:false,json:async()=>({error:{message:'EMAIL_EXISTS'}})}
      : {ok:verified,json:async()=>({localId:'target',email})}
  });
  await assert.rejects(issue(email,'123456',record,true),/session changed/);
  assert.equal(writes,0);
  auth.currentUser={uid:'owner'};
  await assert.rejects(issue(email,'123456',record,true),/current PIN/);
  verified=true;allow=false;
  await assert.rejects(issue(email,'123456',record,true),/cancelled/);
  allow=true;
  assert.equal(await issue(email,'123456',record,true),'target');
  assert.equal(await issue(email,'123456',record,true),'target');
  assert.equal(writes,1);
  row={...record,schoolId:'B'};
  await assert.rejects(issue(email,'123456',record,true),/different assignment/);
});

test('Founder sign-out during signup cleans up only the newly issued identity',async () => {
  const html=fs.readFileSync(path.join(__dirname,'..','founder','web','index.html'),'utf8');
  const code=html.slice(html.indexOf('function founderSession('),html.indexOf('async function ensureFounderVault('));
  const state={user:{uid:'owner'},credentialSession:1}, auth={currentUser:state.user};
  const operations=[];
  const issue=require('node:vm').runInNewContext(code+';issueSchoolLogin',{
    state,auth,db:{},firebaseConfig:{apiKey:'fixture'},ref:(_,p)=>p,get:async()=>({val:()=>true}),
    fetch:async(url,options)=>{
      const method=url.split('accounts:')[1].split('?')[0]; operations.push(method);
      if(method==='signUp') {state.credentialSession++; return {ok:true,json:async()=>({localId:'new',idToken:'new-account-only'})};}
      assert.equal(method,'delete');assert.deepEqual(JSON.parse(options.body),{idToken:'new-account-only'});
      return {ok:true};
    }
  });
  await assert.rejects(issue('parent.a.test@edupulse.app','123456',{schoolId:'A',role:'parent'}),/session changed/i);
  assert.deepEqual(operations,['signUp','delete']);
});
