'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {resetPin} = require('./account-service/reset.cjs');
const {sendPassword} = require('./account-service/password-write.cjs');
const http = require('node:http');

const guard = 'credential_reset_locks/teacher';
const dispatch = guard + '/phase';
const vault = 'founder_credential_vault_v2/owner/entries/teacher';
const cipher = {iv:'test iv', data:'test ciphertext'};
const enabled = 'schools_platform_v1/appConfig/pinResetEnabled';

function fixture() {
  const values = new Map(Object.entries({
    [enabled]:true, founders:{owner:true}, 'founders/owner':true, [vault]:cipher,
    'user_roles/admin':{role:'admin',schoolId:'A'}, 'user_roles/teacher':{role:'teacher',schoolId:'A',displayName:'Example'},
    'schools_platform_v1/schools/A/status':'Active'
  }));
  let now = Date.now(), sequence = 0, writes = 0;
  const auth = {
    verifyIdToken:async () => ({uid:'admin', auth_time:Math.floor(now / 1000)}),
    getUser:async () => ({email:'teacher.a.example@edupulse.app'})
  };
  const ref = path => ({
    get:async () => ({val:() => values.get(path) ?? null}),
    push:() => ({key:'audit-' + ++sequence}),
    update:async changes => values.set(path, {...values.get(path), ...changes}),
    transaction:async fn => {
      const current = values.get(path) ?? null;
      const proposed = fn(current);
      if (proposed === undefined) return {committed:false};
      const next = JSON.parse(JSON.stringify(proposed), (_key,value) => value?.['.sv'] === 'timestamp' ? now : value);
      values.set(path,next);
      return {committed:true, snapshot:{val:() => next}};
    }
  });
  const args = {auth, db:{ref}, token:'fixture', uid:'teacher', schoolId:'A', pin:'123456', clock:() => now,
    prepareWrite:async () => async () => { writes++; assert.equal(values.get(guard).phase,'auth_pending'); },
    commitBatch:async (_auth, _actor, _uid, operation, changes) => {
      const lock = values.get(guard);
      if (lock?.operation !== operation) throw Object.assign(Error('Stale reset'), {status:409});
      if (changes[dispatch]) {
        if (lock.phase !== 'prepared' || !values.get(enabled)) throw Object.assign(Error('Dispatch denied'), {status:403});
        values.set(guard, {...lock, phase:changes[dispatch]});
        return;
      }
      if (changes[guard] !== null) {
        assert.equal(lock.phase,'reserved');
        assert.equal(values.get(enabled),true);
        assert.deepEqual(changes[guard].backups.owner, values.get(vault) ?? {empty:true});
      } else {
        assert.equal(lock.phase,'auth_rejected');
        if (changes[vault]) assert.equal(values.get(vault),null);
      }
      for (const [key,value] of Object.entries(changes)) values.set(key,value);
    }
  };
  return {args, values, advance:ms => now+=ms, writes:() => writes};
}
const deferred = () => Promise.withResolvers();

test('a slow preparer can be replaced without touching its successor', async () => {
  const x=fixture(), ready=deferred(), resume=deferred();
  let retiredInvocations = 0;
  const first=resetPin({...x.args, prepareWrite:async () => {
    ready.resolve(); await resume.promise; return () => { retiredInvocations++; };
  }});
  await ready.promise;
  assert.deepEqual(x.values.get(vault),cipher);
  x.advance(61000);
  await resetPin(x.args);
  const finished=x.values.get(guard);
  resume.resolve();
  await assert.rejects(first,{status:409});
  assert.equal(retiredInvocations,0);
  assert.equal(x.values.get(guard),finished);
  assert.equal(x.writes(),1);
});

test('pending password cannot be overtaken by current or timestamp-only workers', async () => {
  const x=fixture(), entered=deferred(), resume=deferred();
  const first=resetPin({...x.args,prepareWrite:async () => async () => {entered.resolve(); await resume.promise;}});
  await entered.promise;
  x.advance(2 * 60000);
  assert(x.values.get(guard).at > x.args.clock() - 60000);
  await assert.rejects(resetPin(x.args),{status:429});
  resume.resolve(); await first;
  assert.equal(x.values.get(guard).phase,'completed');
  assert.equal(x.values.get(guard).backups,undefined);
});

test('definitive refusal restores the encrypted entry and permits a new reset', async () => {
  const x=fixture();
  const refusal=Object.assign(Error('denied'),{noPasswordWrite:true,status:503});
  await assert.rejects(resetPin({...x.args, prepareWrite:async () => async () => {throw refusal;}}),e=>e===refusal);
  assert.deepEqual(x.values.get(vault),cipher);
  assert.equal(x.values.get(guard),null);
  assert.equal(x.values.get('schools_platform_v1/schools/A/auditLogs/audit-1').action,'RESET_LOGIN_PIN_REFUSED');
  await resetPin(x.args);
  assert.equal(x.writes(),1);
});

test('recovery after an interrupted rollback keeps a more recent vault save', async () => {
  const x=fixture(), commit=x.args.commitBatch;
  const refusal=Object.assign(Error('denied'),{noPasswordWrite:true});
  x.args.commitBatch=async (...args) => {
    if (args.at(-1)[guard] === null) throw Error('database unavailable');
    return commit(...args);
  };
  await assert.rejects(resetPin({...x.args,prepareWrite:async () => async () => {throw refusal;}}));
  assert.equal(x.values.get(guard).phase,'auth_rejected');
  const newer={iv:'new iv', data:'new ciphertext'};
  x.values.set(vault,newer); x.args.commitBatch=commit;
  await assert.rejects(resetPin(x.args),{status:429});
  assert.equal(x.values.get(vault),newer);
  assert.equal(x.values.get(guard),null);
  assert.equal(x.writes(),0);
});

test('a lost preparation acknowledgment restores the original copy without sending a password', async () => {
  const x=fixture(), commit=x.args.commitBatch;
  x.args.commitBatch=async (...args) => {
    await commit(...args);
    if (args.at(-1)[guard] !== null) throw Error('lost database response');
  };
  await assert.rejects(resetPin(x.args));
  assert.deepEqual(x.values.get(vault),cipher);
  assert.equal(x.values.get(guard),null);
  assert.equal(x.writes(),0);
});

test('a committed dispatch with a lost reply recovers without a separate lock read', async () => {
  const x = fixture(), batch = x.args.commitBatch, ref = x.args.db.ref;
  let readUnavailable = false;
  x.args.db.ref = path => {
    const value = ref(path);
    if (path === guard && readUnavailable) value.get = async () => {throw Error('read offline');};
    return value;
  };
  x.args.commitBatch = async (...args) => {
    await batch(...args);
    if (args.at(-1)[dispatch]) {
      readUnavailable = true;
      throw Error('claim response lost');
    }
  };
  await assert.rejects(resetPin(x.args), /claim response lost/);
  assert.equal(x.values.get(guard), null);
  assert.deepEqual(x.values.get(vault), cipher);
  assert.equal(x.writes(), 0);
});

test('the dispatch boundary refuses a reset disabled after eligibility was checked', async () => {
  const x = fixture(), batch = x.args.commitBatch;
  x.args.commitBatch = async (...args) => {
    if (args.at(-1)[dispatch]) x.values.set(enabled, false);
    await batch(...args);
  };
  await assert.rejects(resetPin(x.args), {status:403});
  assert.equal(x.values.get(guard), null);
  assert.deepEqual(x.values.get(vault), cipher);
  assert.equal(x.writes(), 0);
});

test('cooldown starts when the completion transaction commits', async () => {
  const x = fixture(), ref = x.args.db.ref;
  x.args.db.ref = path => {
    const value = ref(path), transaction = value.transaction;
    if (path === guard) value.transaction = fn => transaction(current => {
      const next = fn(current);
      if (next?.phase === 'completed') x.advance(120000);
      return next;
    });
    return value;
  };
  await resetPin(x.args);
  assert.equal(x.values.get(guard).phaseAt, x.args.clock());
  await assert.rejects(resetPin(x.args), {status:429});
  assert.equal(x.writes(), 1);
});

test('an unknown provider result remains locked even after cooldown', async () => {
  const x=fixture();
  await assert.rejects(resetPin({...x.args, prepareWrite:async () => async () => {throw Error('connection lost');}}));
  assert.equal(x.values.get(guard).phase,'auth_pending');
  assert.equal(x.values.get(vault),null);
  x.advance(120000); await assert.rejects(resetPin(x.args),{status:429});
});

test('confirmed Auth update survives audit failure without reissuing a password', async () => {
  const x=fixture(), ref=x.args.db.ref;
  let unavailable=true;
  x.args.db.ref=path => {
    const r=ref(path);
    if (path?.includes('/auditLogs/') && unavailable) r.update=async () => {throw Error('offline');};
    return r;
  };
  await resetPin(x.args);
  assert.equal(x.values.get(guard).phase,'auth_committed');
  unavailable=false; await assert.rejects(resetPin(x.args),{status:429});
  assert.equal(x.values.get(guard).phase,'completed'); assert.equal(x.writes(),1);
});

test('expiry permits settlement of a previously committed reset but not a new reset', async () => {
  const x=fixture(), ref=x.args.db.ref;
  let unavailable=true;
  x.args.db.ref=path => {
    const r=ref(path);
    if (path.includes('/auditLogs/') && unavailable) r.update=async()=>{throw Error('offline');};
    return r;
  };
  await resetPin(x.args);
  assert.equal(x.values.get(guard).phase,'auth_committed');
  x.values.set('schools_platform_v1/schools/A/licenseExpiresAt',x.args.clock()-1);
  unavailable=false;
  await assert.rejects(resetPin(x.args),{status:429});
  assert.equal(x.values.get(guard).phase,'completed');
  await assert.rejects(resetPin(x.args),{status:403});
  assert.equal(x.writes(),1);
});
test('expired school entitlement denies new resets and does not change existing credentials', async () => {
  const x=fixture();
  x.values.set('schools_platform_v1/schools/A/licenseExpiresAt', x.args.clock()-1);
  await assert.rejects(resetPin(x.args), {status:403});
  assert.equal(x.writes(),0);
  assert.deepEqual(x.values.get(vault),cipher);
});

test('authorization change before preparation preserves both the vault and password', async () => {
  const x=fixture();
  await assert.rejects(resetPin({...x.args,prepareWrite:async () => {x.values.set(enabled,false); return () => assert.fail();}}),{status:403});
  assert.deepEqual(x.values.get(vault),cipher); assert.equal(x.values.get(guard),null);
});
test('lookup and token backend failures retain their source error', async () => {
  for (const method of ['getUser','verifyIdToken']) {
    const x=fixture(), error=Object.assign(Error('unavailable'),{code:'auth/internal-error'});
    x.args.auth[method]=async () => {throw error;};
    await assert.rejects(resetPin(x.args),e=>e===error);
    assert.equal(x.writes(),0);
  }
});
test('reservation and completion verify server-confirmed ownership including a cold cache', async () => {
  for (const result of ['cold','null','foreign']) {
    const x=fixture(), ref=x.args.db.ref;
    x.args.db.ref=path => {
      const r=ref(path), original=r.transaction;
      if (path===guard) r.transaction=async fn => {
        if (result==='cold' && x.values.get(guard)?.phase==='auth_pending') assert.equal(fn(null),null);
        const tx=await original(fn);
        if (tx.snapshot?.val()?.phase==='reserved' && result!=='cold') {
          tx.snapshot={val:() => result==='null'?null:{operation:'another',phase:'reserved'}};
        }
        return tx;
      };
      return r;
    };
    if (result==='cold') { await resetPin(x.args); assert.equal(x.writes(),1); }
    else { await assert.rejects(resetPin(x.args),{status:409}); assert.equal(x.writes(),0); }
  }
});

test('password transport sends one POST and classifies only explicit provider responses', async () => {
  let status, body, count=0;
  const server=http.createServer((req,res) => {
    count++; assert.equal(req.method,'POST'); assert.equal(req.headers['x-goog-request-reason'],'EduPulse reset operation');
    const chunks=[];
    req.on('data',chunk=>chunks.push(chunk));
    req.on('end',()=>{
      const requestBody=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      assert.equal(requestBody.localId,'teacher');
      assert.equal(requestBody.password,'123456');
      if (status===0) {req.socket.destroy(); return;}
      res.writeHead(status,{Location:'/unexpected'}); res.end(body);
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const url=new URL('http://127.0.0.1:'+server.address().port+'/update');
    for (const [code,response,expected] of [
      [200,{localId:'teacher'},'ok'], [403,{error:{status:'PERMISSION_DENIED'}},'refused'],
      [400,{error:{message:'INVALID_PASSWORD'}},'refused'], [500,{error:{status:'INTERNAL'}},'unknown'],
      [302,{},'unknown'], [200,{localId:'other'},'unknown'], [403,{},'unknown'], [0,{},'unknown']
    ]) {
      status=code; body=JSON.stringify(response);
      const before=count;
      const request=sendPassword(url,'fixture','teacher','123456','operation');
      if (expected==='ok') await request;
      else await assert.rejects(request,e=>Boolean(e.noPasswordWrite)===(expected==='refused'));
      assert.equal(count,before+1);
    }
  } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('an old timestamp-only lock requires a recorded retirement covering that worker', async () => {
  const x=fixture(), at=x.args.clock()-120000;
  x.values.set(guard,{at,by:'legacy'});
  await assert.rejects(resetPin(x.args),{status:429});
  x.values.set('credential_reset_control/legacyDrainedThrough',at-1);
  await assert.rejects(resetPin(x.args),{status:429});
  x.values.set('credential_reset_control/legacyDrainedThrough',at+1);
  await resetPin(x.args);
  assert.equal(x.writes(),1);
});

test('a terminal receipt reconciles only its operation without a second password submission', async () => {
  for (const outcome of ['auth_committed','auth_rejected',null]) {
    const x=fixture();
    await assert.rejects(resetPin({...x.args,prepareWrite:async () => async () => {throw Error('response lost');}}));
    const pending=x.values.get(guard);
    x.advance(61000);
    await assert.rejects(resetPin({...x.args,lookupReceipt:async (_auth,uid,lock) => {
      assert.equal(uid,'teacher'); assert.equal(lock.operation,pending.operation); return outcome;
    }}),{status:429});
    assert.equal(x.writes(),0);
    if (outcome==='auth_committed') assert.equal(x.values.get(guard).phase,'completed');
    if (outcome==='auth_rejected') assert.deepEqual(x.values.get(vault),cipher);
    if (outcome===null) assert.equal(x.values.get(guard).phase,'auth_pending');
  }
});

test('redacted, ambiguous and unrelated audit entries cannot reconcile a password', () => {
  const {receiptOutcome}=require('./account-service/reset-receipt.cjs');
  const expected={logName:'project audit log',principal:'worker@example.test',reasons:['EduPulse reset operation'],uid:'teacher'};
  const payload={'@type':'type.googleapis.com/google.cloud.audit.AuditLog',serviceName:'identitytoolkit.googleapis.com',
    methodName:'google.cloud.identitytoolkit.v1.AccountManagementService.SetAccountInfo',
    authenticationInfo:{principalEmail:expected.principal},requestMetadata:{requestAttributes:{reason:expected.reasons[0]}},
    request:{localId:'teacher'},response:{localId:'teacher'}};
  const record={logName:expected.logName,protoPayload:payload};
  const outcome=(...entries)=>receiptOutcome({entries},expected);
  assert.equal(outcome(record),'auth_committed');
  assert.equal(outcome({...record,protoPayload:{...payload,response:null,status:{code:7}}}),'auth_rejected');
  for (const change of [{response:{}},{status:{code:13}},{request:{localId:'other'}},
                       {requestMetadata:{}},{authenticationInfo:{principalEmail:'other'}}]) {
    assert.equal(outcome({...record,protoPayload:{...payload,...change}}),null);
  }
  assert.equal(outcome(record,record),null);
  assert.equal(receiptOutcome({entries:[record],nextPageToken:'more'},expected),null);
});

test('expired preparation restores saved credentials and fences its former worker', async () => {
  const x = fixture(), staged = deferred(), resume = deferred(), batch = x.args.commitBatch;
  const first = resetPin({...x.args, commitBatch:async (...params) => {
    await batch(...params);
    if (params.at(-1)[guard]?.phase === 'prepared') { staged.resolve(); await resume.promise; }
  }});
  await staged.promise;
  assert.equal(x.values.get(guard).phase, 'prepared');
  x.advance(61000);
  await assert.rejects(resetPin(x.args), {status:429});
  assert.deepEqual(x.values.get(vault), cipher);
  assert.equal(x.values.get('credential_reset_versions/A/teacher').phase, 'settled');
  resume.resolve();
  await assert.rejects(first, {status:409});
  assert.equal(x.writes(), 0);
  await resetPin(x.args);
  assert.equal(x.writes(), 1);
});

test('Founder can finish the original audit after a school transfer without a password write', async () => {
  const x = fixture(), ref = x.args.db.ref;
  let offline = true;
  x.args.db.ref = path => {
    const value = ref(path);
    if (offline && path?.includes('/auditLogs/')) value.update = async () => {throw Error('offline');};
    return value;
  };
  await resetPin(x.args);
  x.values.set('user_roles/teacher', {schoolId:'B', role:'teacher'});
  x.args.auth.verifyIdToken = async () => ({uid:'owner',auth_time:Math.floor(x.args.clock()/1000)});
  offline = false;
  await assert.rejects(resetPin({...x.args,schoolId:'B'}), {status:429});
  assert.equal(x.values.get(guard).phase,'completed');
  assert.equal(x.values.get('schools_platform_v1/schools/A/auditLogs/audit-1').action,'RESET_LOGIN_PIN');
  assert.equal(x.writes(),1);
});

test('Cloud receipt search follows empty pages and checks legacy and current request reasons', async t => {
  const {lookupResetReceipt,requestReason} = require('./account-service/reset-receipt.cjs');
  const operation='cccccccc-dddd-eeee-ffff-000000000001', uid='teacher';
  const project='edupulse-pin-reset-qa', principal='fixture@example.test';
  const auth={app:{options:{projectId:project,credential:{getAccessToken:async()=>({access_token:'fixture'})}}}};
  const saved=process.env.EDUPULSE_RESET_AUDIT_PRINCIPAL, emulator=process.env.FIREBASE_AUTH_EMULATOR_HOST;
  process.env.EDUPULSE_RESET_AUDIT_PRINCIPAL=principal;
  delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
  t.after(()=>{
    if(saved===undefined) delete process.env.EDUPULSE_RESET_AUDIT_PRINCIPAL; else process.env.EDUPULSE_RESET_AUDIT_PRINCIPAL=saved;
    if(emulator!==undefined) process.env.FIREBASE_AUTH_EMULATOR_HOST=emulator;
  });
  let pages, calls;
  t.mock.method(globalThis,'fetch',async (_url,opts)=>{
    const body=JSON.parse(opts.body); calls.push(body);
    return {ok:true,json:async()=>pages.shift()};
  });
  const makeEntry=reason=>({logName:'projects/'+project+'/logs/cloudaudit.googleapis.com%2Fdata_access',
    protoPayload:{'@type':'type.googleapis.com/google.cloud.audit.AuditLog',
      serviceName:'identitytoolkit.googleapis.com',methodName:'google.cloud.identitytoolkit.v1.AccountManagementService.SetAccountInfo',
      authenticationInfo:{principalEmail:principal},requestMetadata:{requestAttributes:{reason}},request:{localId:uid},response:{localId:uid}}});
  for(const protocol of [2,3]) {
    const reason=protocol===2 ? Buffer.from('edupulse-reset/'+operation).toString('base64') : requestReason(operation);
    const entry=makeEntry(reason);
    pages=[{nextPageToken:'next'},{entries:[entry]}]; calls=[];
    assert.equal(await lookupResetReceipt(auth,uid,{operation,protocol}),'auth_committed');
    assert.equal(calls[1].pageToken,'next'); assert(calls[0].filter.includes(reason));
    assert(calls.every(call=>call.orderBy==='timestamp desc'));
    pages=[{entries:[entry],nextPageToken:'again'},{entries:[entry]}]; calls=[];
    assert.equal(await lookupResetReceipt(auth,uid,{operation,protocol}),null);
    pages=[{nextPageToken:'cycle'},{nextPageToken:'cycle'}]; calls=[];
    assert.equal(await lookupResetReceipt(auth,uid,{operation,protocol}),null);
  }
});
