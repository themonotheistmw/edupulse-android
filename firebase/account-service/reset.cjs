'use strict';

const editableRoles = new Set(['teacher', 'accountant', 'parent']);
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/;
const {randomUUID} = require('node:crypto');
const {preparePasswordWrite} = require('./password-write.cjs');
const {guardedBatch} = require('./reset-batch.cjs');
const heldTime = Date.UTC(9999, 0, 1);
const {lookupResetReceipt} = require('./reset-receipt.cjs');
const {installationAllowed} = require('./installation-license.cjs');
const cooldown = 60000;
const serverTimestamp = {'.sv':'timestamp'};
const credentialErrors = new Set(['auth/argument-error','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found']);
function authFailure(error, status) {
  if (credentialErrors.has(error?.code)) throw rejected(status);
  if (error?.code === 'auth/too-many-requests') throw rejected(429);
  throw error;
}
function rejected(status) {
  return Object.assign(new Error('Reset unavailable.'), {status});
}

// All target permissions come from the authoritative role record. No client-selected role is trusted.
async function resetPin({auth, db, token, uid, pin, schoolId, clock = Date.now,
  prepareWrite = preparePasswordWrite, commitBatch = guardedBatch, lookupReceipt = lookupResetReceipt}) {
  if (typeof uid !== 'string' || !uidPattern.test(uid) || typeof pin !== 'string' || !/^[0-9]{6,12}$/.test(pin) ||
      typeof schoolId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(schoolId)) throw rejected(400);
  const caller = await auth.verifyIdToken(token, true).catch(error => authFailure(error, 401));
  const age = Math.floor(clock() / 1000) - caller.auth_time;
  if (!Number.isFinite(age) || age < 0 || age > 300 || caller.uid === uid) throw rejected(403);
  const read = async path => (await db.ref(path).get()).val();
  const check = async ({allowExpired = false} = {}) => {
    if (await read('schools_platform_v1/appConfig/pinResetEnabled') !== true) throw rejected(403);
    const [actor, target, founder, protectedUid, school, licenseExpiresAt, user] = await Promise.all([
      read('user_roles/'+caller.uid), read('user_roles/'+uid), read('founders/'+caller.uid),
      read('founders/'+uid), read('schools_platform_v1/schools/'+schoolId+'/status'),
      read('schools_platform_v1/schools/'+schoolId+'/licenseExpiresAt'),
      auth.getUser(uid).catch(error => {
        if (error?.code === 'auth/user-not-found') return null;
        return authFailure(error, 403);
      })
    ]);
    if (!(founder === true || (actor?.role === 'admin' && actor.schoolId === schoolId)) ||
        protectedUid === true || school !== 'Active' ||
        (!allowExpired && licenseExpiresAt != null && (!Number.isFinite(licenseExpiresAt) || licenseExpiresAt <= clock())) || !editableRoles.has(target?.role) ||
        target.schoolId !== schoolId || !user || user.disabled) throw rejected(403);
    const email = String(user.email || '').toLowerCase();
    const [kind, code, identifier] = email.split('@')[0].split('.');
    const actual = /^(teacher|accountant|parent)\.[a-z0-9]+\.[a-z0-9]+@edupulse\.app$/.test(email);
    const slug = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g,'');
    if (!actual || code !== slug(schoolId) || (target.role === 'parent') !== (kind === 'parent') ||
        (target.loginEmail && target.loginEmail.toLowerCase() !== email) ||
        (!target.loginEmail && identifier !== slug(target.role === 'parent' ? target.admNo : target.displayName))) throw rejected(403);
    if (target.role === 'parent') {
      if (!uidPattern.test(target.studentId || '')) throw rejected(403);
      const student = await read('schools_platform_v1/schools/'+schoolId+'/students/'+target.studentId);
      if (!student || student.status === 'Left' || slug(student.admNo) !== identifier) throw rejected(403);
    }
    if(!allowExpired && founder!==true && !(await installationAllowed(db,caller,schoolId,clock)))throw rejected(403);
    return founder === true ? 'founder' : 'admin';
  };
  // A freshly authenticated Founder may finish an existing operation for its
  // original school even after the account moves. A new write still needs all
  // current eligibility checks.
  const recoveryFounder = await read('founders/' + caller.uid) === true;
  if (!recoveryFounder) await check({allowExpired:true});
  const guardPath = 'credential_reset_locks/' + uid;
  const guard = db.ref(guardPath);
  const auditPath = 'schools_platform_v1/schools/' + schoolId + '/auditLogs/';
  const vaultPath = founder => 'founder_credential_vault_v2/' + founder + '/entries/' + uid;
  const batch = (operation, changes) => commitBatch(auth, caller.uid, uid, operation, changes);
  let prior = (await guard.get()).val();

  async function transition(lock, from, to) {
    const result = await guard.transaction(current => {
      // The SDK may call back with a cold local cache before the server retries.
      if (current == null) return null;
      if (current.operation !== lock.operation || current.phase !== from) return undefined;
      const completed = to === 'completed';
      const next = {...current, phase:to, phaseAt:completed ? serverTimestamp : clock(),
        at:completed ? serverTimestamp : heldTime};
      if (to === 'auth_committed') delete next.backups;
      return next;
    });
    const confirmed = result.snapshot?.val();
    if (!result.committed || confirmed?.operation !== lock.operation || confirmed.phase !== to) throw rejected(409);
    return confirmed;
  }

  const originalAudit = lock => db.ref('schools_platform_v1/schools/' + lock.schoolId + '/auditLogs/' + lock.auditKey);
  const versionPath = school => 'credential_reset_versions/' + school + '/' + uid;
  async function finishCommitted(lock) {
    await originalAudit(lock).update({action:'RESET_LOGIN_PIN', recordedAt:lock.phaseAt ?? lock.at});
    if (lock.protocol >= 3) {
      const marked = await db.ref(versionPath(lock.schoolId)).transaction(current => {
        if (current == null) return null;
        if (current.operation === lock.operation) return {operation:lock.operation, phase:'settled'};
      });
      if (!marked.committed || marked.snapshot?.val()?.operation !== lock.operation) throw rejected(409);
    }
    await transition(lock, 'auth_committed', 'completed');
  }

  async function finishRejected(lock) {
    const changes = {[guardPath]:null};
    if (lock.protocol >= 3) changes[versionPath(lock.schoolId)] = {operation:lock.operation, phase:'settled'};
    await Promise.all(Object.entries(lock.backups || {}).map(async ([founder, entry]) => {
      if (entry.empty || await read('founders/' + founder) !== true) return;
      const path = vaultPath(founder);
      if (await read(path) == null) changes[path] = entry;
    }));
    await originalAudit(lock).update({action:'RESET_LOGIN_PIN_REFUSED', recordedAt:lock.phaseAt});
    // The rules atomically check the original operation and all restore slots.
    // A concurrent vault save or a finished recovery cannot be overwritten.
    await batch(lock.operation, changes);
  }

  async function recordUnsubmitted(operation) {
    // This invocation knows the writer was never called. Commit that fact
    // even when the acknowledgment or a separate read was unavailable.
    const result = await guard.transaction(current => {
      if (current == null) return null;
      if (current.operation !== operation) return undefined;
      if (current.phase === 'reserved') return null;
      if (!['prepared','auth_pending','auth_rejected'].includes(current.phase)) return undefined;
      return {...current, phase:'auth_rejected', phaseAt:clock()};
    });
    const lock = result.snapshot?.val();
    if (result.committed && lock?.operation === operation && lock.phase === 'auth_rejected') {
      await finishRejected(lock);
    }
  }

  // A terminal, correlated provider receipt can settle a lost response. Age
  // alone only determines when to look, never whether the PIN was changed.
  const maySettle = prior && (prior.schoolId === schoolId || recoveryFounder) &&
    /^[A-Za-z0-9_-]{1,80}$/.test(prior.schoolId || '') && uidPattern.test(prior.auditKey || '');
  if (maySettle && prior.phase === 'prepared' && clock() - prior.phaseAt >= cooldown) {
    // Only the winner of prepared -> auth_pending may dispatch. Reclaiming
    // an abandoned preparation atomically prevents its old worker from sending.
    prior = await transition(prior, 'prepared', 'auth_rejected');
  }
  if (maySettle && prior.phase === 'auth_pending' && [2,3].includes(prior.protocol) &&
      clock() - prior.phaseAt >= cooldown) {
    const outcome = await lookupReceipt(auth, uid, prior).catch(() => null);
    if (outcome === 'auth_committed' || outcome === 'auth_rejected') {
      prior = await transition(prior, 'auth_pending', outcome);
    }
  }
  if (prior && ['auth_committed','auth_rejected'].includes(prior.phase)) {
    if (!maySettle) throw rejected(409);
    if (prior.phase === 'auth_committed') await finishCommitted(prior);
    else await finishRejected(prior);
    throw rejected(429);
  }
  // Settlement of previously accepted operations is distinct from a new dispatch.
  await check();
  // Old timestamp-only records cannot distinguish a delayed worker from one
  // that finished. Only a recorded retirement of that generation admits them.
  const drainedThrough = prior && !prior.phase ? await read('credential_reset_control/legacyDrainedThrough') : null;
  const now = clock();
  const operation = randomUUID();
  const auditKey = db.ref(auditPath.slice(0,-1)).push().key;
  // Legacy workers only inspect 'at'. Keep it in the future until any possible
  // password mutation is settled. Current workers age reservations by phaseAt.
  const reserved = {protocol:3, at:heldTime, phaseAt:now, by:caller.uid, operation, phase:'reserved', schoolId, auditKey};
  const acquired = await guard.transaction(current => {
    if (current && !current.phase && !(Number.isFinite(drainedThrough) && drainedThrough <= now &&
        Number.isFinite(current.at) && current.at <= drainedThrough)) return undefined;
    if (current?.phase && !['reserved','completed'].includes(current.phase)) return undefined;
    if (current && (current.phaseAt ?? current.at) > now - cooldown) return undefined;
    return reserved;
  });
  const owned = acquired.snapshot?.val();
  if (!acquired.committed) throw rejected(429);
  if (owned?.operation !== operation || owned.phase !== 'reserved') throw rejected(409);

  let submitted = false;
  try {
    const founders = await read('founders') || {};
    const backups = {};
    const changes = {};
    await Promise.all(Object.keys(founders).filter(id => founders[id] === true).map(async id => {
      const path = vaultPath(id);
      const entry = await read(path);
      if (entry != null && (typeof entry.iv !== 'string' || typeof entry.data !== 'string')) throw rejected(409);
      backups[id] = entry == null ? {empty:true} : {iv:entry.iv, data:entry.data};
      changes[path] = null;
    }));
    const writePassword = await prepareWrite(auth);
    const operatorRole = await check();
    changes[auditPath + auditKey] = {actorUid:caller.uid, role:operatorRole, action:'RESET_LOGIN_PIN_REQUESTED',
      target:uid, recordedAt:now};
    changes[versionPath(schoolId)] = {operation, phase:'pending'};
    changes[guardPath] = {...reserved, phase:'prepared', phaseAt:clock(), backups};
    // One conditional database commit covers the reservation, encrypted copies
    // and audit. A stopped preparer cannot remove a successor's saved PIN.
    await batch(operation, changes);
    await check();
    await batch(operation, {[guardPath + '/phase']:'auth_pending'});
    submitted = true;
    await writePassword(uid, pin, operation);
  } catch (error) {
    if (!submitted || error.noPasswordWrite === true) {
      for (const delay of [0, 100, 400]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        try {
          await recordUnsubmitted(operation);
          break;
        } catch { /* A later caller can finish a persisted refusal. */ }
      }
    }
    throw error;
  }
  // Once Auth confirms the change, a database outage must not invite a repeat.
  try {
    const committed = await transition(reserved, 'auth_pending', 'auth_committed');
    await finishCommitted(committed);
  } catch { /* Keep the operation for reconciliation. */ }
}
module.exports = {resetPin};
