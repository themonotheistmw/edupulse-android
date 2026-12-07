'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const firebase = require('firebase/compat/app');
require('firebase/compat/auth');
require('firebase/compat/database');

const projectId = 'demo-edupulse';
const config = {projectId, apiKey:'demo-key', databaseURL:'https://demo-edupulse.firebaseio.com'};
function client(config, name) {
  const app = firebase.initializeApp(config, name);
  app.auth().useEmulator('http://127.0.0.1:9099', {disableWarnings:true});
  app.database().useEmulator('127.0.0.1', 9000);
  return app;
}
const issue = vm.runInNewContext(fs.readFileSync('../app/src/main/assets/school-accounts.js','utf8') + ';issueSchoolAccount',
  {crypto:require('node:crypto').webcrypto});
const sdk = {initializeApp:client, auth:firebase.auth, database:firebase.database};
(async () => {
  const env = await initializeTestEnvironment({projectId,database:{host:'127.0.0.1',port:9000,
    rules:fs.readFileSync('database.rules.json','utf8')}});
  const signed = client(config,'normal-login');
  try {
    await env.withSecurityRulesDisabled(c => c.database().ref().set({
      founders:{founder:true}, user_roles:{admin:{schoolId:'A',role:'admin'}},
      schools_platform_v1:{schools:{A:{status:'Active',students:{p:{admNo:'A17',status:'Active'}}},B:{status:'Active'}}}
    }));
    const db = env.authenticatedContext('admin').database();
    const owner = env.authenticatedContext('founder').database();
    const args = {firebase:sdk,config,db,issuer:'admin',schoolId:'A',email:'teacher.a.example@edupulse.app',
      pin:'615982',record:{role:'teacher',displayName:'Example'}};
    assert.equal(await issue(args),'Login ready');
    await signed.auth().signInWithEmailAndPassword(args.email,args.pin);
    const target = 'user_roles/' + signed.auth().currentUser.uid;
    const read = async (database,path) => (await database.ref(path).once('value')).val();
    assert.equal((await read(owner,target)).schoolId,'A');
    assert.equal((await read(signed.database(),target)).role,'teacher');
    assert.equal(await issue(args),'Already active');
    await db.ref(target).remove();
    assert.equal(await read(owner,target),null);
    await assertFails(signed.database().ref('schools_platform_v1/schools/A/students').once('value'));
    await assert.rejects(issue({...args,pin:'123123'}));
    assert.equal(await read(owner,target),null);
    assert.equal(await issue(args),'Login ready');
    assert.equal((await read(owner,target)).loginEmail,args.email);
    const family = {...args,email:'parent.a.a17@edupulse.app',record:{role:'parent',studentId:'p',admNo:'A17'}};
    assert.equal(await issue(family),'Login ready');
    await signed.auth().signInWithEmailAndPassword(family.email,family.pin);
    assert.equal((await read(signed.database(),'user_roles/'+signed.auth().currentUser.uid)).studentId,'p');
    await assert.rejects(issue({...family,email:'parent.a.other@edupulse.app',record:{...family.record,studentId:'absent'}}));
    await assert.rejects(issue({...args,email:'teacher.b.other@edupulse.app',schoolId:'B'}));
    await assertFails(db.ref('user_roles/admin').remove());
    const adminApp = require('firebase-admin/app').initializeApp({projectId,databaseURL:config.databaseURL}, 'reset-test');
    const adminAuth = require('firebase-admin/auth').getAuth(adminApp);
    const adminDb = require('firebase-admin/database').getDatabase(adminApp);
    try {
      const operator = (await signed.auth().createUserWithEmailAndPassword('admin.a.office@edupulse.app','771488')).user;
      await adminDb.ref('user_roles/'+operator.uid).set({schoolId:'A',role:'admin'});
      const token = await operator.getIdToken();
      const reset = require('./account-service/reset.cjs').resetPin;
      const targetUid = target.split('/')[1];
      const resetArgs = {auth:adminAuth,db:adminDb,token,uid:targetUid,pin:'719653',schoolId:'A'};
      await assert.rejects(reset({...resetArgs, schoolId:'B'}));
      await assert.rejects(reset({...resetArgs, uid:operator.uid}));
      await assert.rejects(reset({...resetArgs, token:'invalid'}));
      await assert.rejects(reset({...resetArgs, pin:'short'}));
      await assert.rejects(reset({...resetArgs, clock:()=>Date.now()+600000}));
      await adminDb.ref('schools_platform_v1/appConfig/pinResetEnabled').set(true);
      await assert.rejects(reset({...resetArgs, schoolId:'B'}));
      const vault = adminDb.ref('founder_credential_vault_v2/founder/entries/' + targetUid);
      const lock = adminDb.ref('credential_reset_locks/' + targetUid);
      const original = {iv:'first IV',data:'first encrypted value'};
      const newer = {iv:'replacement IV',data:'replacement encrypted value'};
      await vault.set(original);
      const {guardedBatch} = require('./account-service/reset-batch.cjs');
      let sent = false;
      let rejectedPreparationPaths = [];
      // The server compares the captured ciphertext when it commits the batch.
      // A fresh vault save wins, even against the worker's privileged connection.
      await assert.rejects(reset({...resetArgs,
        prepareWrite:async () => async () => {sent=true;},
        commitBatch:async (...params) => {
          const changes = params.at(-1);
          if (changes['credential_reset_locks/' + targetUid]?.phase === 'prepared') {
            rejectedPreparationPaths = Object.keys(changes).filter(path => path.includes('/auditLogs/') || path.startsWith('credential_reset_versions/'));
            await vault.set(newer);
          }
          return guardedBatch(...params);
        }
      }));
      assert.equal(sent,false);
      assert.deepEqual((await vault.get()).val(),newer);
      assert.equal((await lock.get()).val(),null);
      assert.equal(rejectedPreparationPaths.length, 2);
      for (const path of rejectedPreparationPaths) assert.equal((await adminDb.ref(path).get()).val(),null, 'Rejected preparation leaked '+path);
      const resetSwitch = adminDb.ref('schools_platform_v1/appConfig/pinResetEnabled');
      await assert.rejects(reset({...resetArgs,
        prepareWrite:async () => async () => {sent=true;},
        commitBatch:async (...params) => {
          if (Object.keys(params.at(-1)).some(path => path === 'credential_reset_locks/' + targetUid + '/phase')) {
            await resetSwitch.set(false);
          }
          return guardedBatch(...params);
        }
      }));
      assert.equal(sent,false);
      assert.deepEqual((await vault.get()).val(),newer);
      assert.equal((await lock.get()).val(),null);
      await resetSwitch.set(true);
      const refused = Object.assign(Error('fixture: Auth refused update'),{noPasswordWrite:true,status:503});
      await assert.rejects(reset({...resetArgs,prepareWrite:async () => async () => {throw refused;}}), e=>e===refused);
      assert.equal((await lock.get()).val(),null);
      assert.deepEqual((await vault.get()).val(),newer);
      await reset(resetArgs);
      assert.equal((await vault.get()).val(),null);
      await assert.rejects(reset(resetArgs));
      await assert.rejects(signed.auth().signInWithEmailAndPassword(args.email,args.pin));
      const restored = await signed.auth().signInWithEmailAndPassword(args.email,resetArgs.pin);
      assert.equal(restored.user.uid,targetUid);
      assert.equal((await read(owner,target)).schoolId,'A');
      console.log('An authorized Admin reset a forgotten PIN; old PIN denied, new PIN works, UID retained.');
    } finally { await require('firebase-admin/app').deleteApp(adminApp); }
    console.log('Auth + Database: issue, sign in, revoke, recover, protect scope and link family passed.');
  } finally {
    signed.database().goOffline();
    await signed.auth().signOut();
    await signed.delete();
    await env.cleanup();
  }
})().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
