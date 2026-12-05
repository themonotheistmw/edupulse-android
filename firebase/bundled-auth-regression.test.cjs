'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sdk = fs.readFileSync('app/src/main/embedded/firebase-sdk/firebase-auth-compat.js','utf8');
test('asynchronous invalidation signs out disabled current user',async()=>{
  const start=sdk.indexOf('async function _e('),end=sdk.indexOf('class ye',start);
  assert(start>=0&&end>start);
  class FirebaseError extends Error {constructor(code){super(code);this.code=code;}}
  const invalidate=vm.runInNewContext(sdk.slice(start,end)+';_e',{g:FirebaseError});
  let signedOut=0;
  const user={auth:{signOut:async expected=>{assert.equal(expected,user);signedOut++;}}};user.auth.currentUser=user;
  const error=new FirebaseError('auth/user-disabled');
  await assert.rejects(invalidate(user,Promise.reject(error)),e=>e===error);
  assert.equal(signedOut,1);
  assert.equal(await invalidate(user,Promise.resolve(42)),42);
});
test('queued invalidation keeps a replacement session signed in', async () => {
  const start = sdk.indexOf('async signOut(e){'), end = sdk.indexOf('setPersistence(e)', start);
  assert(start >= 0 && end > start);
  const Probe = vm.runInNewContext('(class Probe{'+sdk.slice(start,end)+'})',
    {Oi:{_isFirebaseServerApp:()=>false}});
  const auth = new Probe(), replaced = {}, replacement = {};
  auth.currentUser = replaced;
  auth.beforeStateQueue = {runMiddleware:async () => {}};
  auth.queue = callback => Promise.resolve().then(callback);
  auth.directlySetCurrentUser = async user => {auth.currentUser = user;};
  auth.notifyAuthListeners = () => {};
  const invalidating = auth.signOut(replaced);
  auth.currentUser = replacement;
  await invalidating;
  assert.equal(auth.currentUser, replacement);
  await auth.signOut(replacement);
  assert.equal(auth.currentUser, null);
});
test('async IndexedDB failure closes connection and retries',async()=>{
  const start=sdk.indexOf('async _withRetries('),end=sdk.indexOf('async initializeServiceWorkerMessaging',start);
  assert(start>=0&&end>start);
  const Probe=vm.runInNewContext('(class Probe{'+sdk.slice(start,end)+'})');
  const p=new Probe();let closed=0,calls=0;
  p._openDb=async()=>p.db={close:()=>closed++};
  assert.equal(await p._withRetries(async()=>{if(++calls===1)throw Error('transient');return 42;}),42);
  assert.equal(closed,1);assert.equal(calls,2);
});
