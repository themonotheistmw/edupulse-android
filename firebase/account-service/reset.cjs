'use strict';

const editableRoles = new Set(['teacher', 'accountant', 'parent']);
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/;
const {randomUUID} = require('node:crypto');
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
async function resetPin({auth, db, token, uid, pin, schoolId, clock = Date.now}) {
  if (typeof uid !== 'string' || !uidPattern.test(uid) || typeof pin !== 'string' || !/^[0-9]{6,12}$/.test(pin) ||
      typeof schoolId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(schoolId)) throw rejected(400);
  const caller = await auth.verifyIdToken(token, true).catch(error => authFailure(error, 401));
  const age = Math.floor(clock() / 1000) - caller.auth_time;
  if (!Number.isFinite(age) || age < 0 || age > 300 || caller.uid === uid) throw rejected(403);
  const read = async path => (await db.ref(path).get()).val();
  const check = async () => {
    if (await read('schools_platform_v1/appConfig/pinResetEnabled') !== true) throw rejected(403);
    const [actor, target, founder, protectedUid, school, user] = await Promise.all([
      read('user_roles/'+caller.uid), read('user_roles/'+uid), read('founders/'+caller.uid),
      read('founders/'+uid), read('schools_platform_v1/schools/'+schoolId+'/status'),
      auth.getUser(uid).catch(error => {
        if (error?.code === 'auth/user-not-found') return null;
        return authFailure(error, 403);
      })
    ]);
    if (!(founder === true || (actor?.role === 'admin' && actor.schoolId === schoolId)) ||
        protectedUid === true || school !== 'Active' || !editableRoles.has(target?.role) ||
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
    return founder === true ? 'founder' : 'admin';
  };
  await check();
  const guard = db.ref('credential_reset_locks/'+uid);
  // Reconcile a known completed Auth write without issuing another password.
  const prior = (await guard.get()).val();
  if (prior?.phase === 'auth_committed') {
    if (prior.schoolId !== schoolId || !uidPattern.test(prior.auditKey || '')) throw rejected(409);
    await db.ref('schools_platform_v1/schools/'+schoolId+'/auditLogs/'+prior.auditKey)
      .update({action:'RESET_LOGIN_PIN',recordedAt:prior.at});
    await guard.transaction(current => current == null ? null : current.operation === prior.operation && current.phase === 'auth_committed'
      ? {...current,phase:'completed',at:clock()} : undefined);
    throw rejected(429);
  }
  const now = clock();
  const operation = randomUUID();
  const audit = db.ref('schools_platform_v1/schools/'+schoolId+'/auditLogs').push();
  // Never expire a possibly in-flight Auth write. Fail closed until its outcome
  // is established. An expired pre-Auth reservation can be replaced: the
  // original worker must still atomically prove ownership before Auth.
  const acquired = await guard.transaction(current => {
    if (current?.phase && !['reserved','completed'].includes(current.phase)) return undefined;
    if (current && current.at > now-60000) return undefined;
    return {at:now, by:caller.uid, operation, phase:'reserved', schoolId, auditKey:audit.key};
  });
  if (!acquired.committed) throw rejected(429);
  const transition = async phase => {
    const previous = {auth_pending:'reserved',auth_committed:'auth_pending',completed:'auth_committed'}[phase];
    // RTDB can initially invoke a transaction with a null local cache even
    // when the server holds our reservation. Propose null in that case so
    // the server compares hashes and retries against the authoritative value.
    // A committed null is never treated as ownership.
    const result = await guard.transaction(current => current == null ? null : current.operation === operation && current.phase === previous
      ? {...current, phase, at:clock()} : undefined);
    const confirmed = result.snapshot?.val();
    if (!result.committed || confirmed?.operation !== operation || confirmed.phase !== phase) throw rejected(409);
  };
  const unlock = async () => guard.transaction(current => current == null || current.operation === operation ? null : undefined);
  let writing = false;
  try {
    const operatorRole = await check();
    const founders = await read('founders') || {};
    const changes = {};
    for (const [id, active] of Object.entries(founders)) {
      if (active === true) changes['founder_credential_vault_v2/'+id+'/entries/'+uid] = null;
    }
    changes['schools_platform_v1/schools/'+schoolId+'/auditLogs/'+audit.key] =
      {actorUid:caller.uid, role:operatorRole, action:'RESET_LOGIN_PIN_REQUESTED', target:uid, recordedAt:now};
    // Invalidate stale copies before a password can change; never log a PIN.
    // Fence vault and audit mutations as well as the Auth write. Once this
    // transition succeeds, no other reset may reclaim the reservation.
    await check();
    await transition('auth_pending');
    await check();
    await db.ref().update(changes);
    await check();
    writing = true;
    await auth.updateUser(uid, {password:pin});
    // A confirmed password change must not be reported as a failed reset just
    // because an audit write failed. Keep the lock for reconciliation if needed.
    try {
      await transition('auth_committed');
      await audit.update({action:'RESET_LOGIN_PIN',recordedAt:clock()});
      await transition('completed');
    } catch (_) {
      // The persisted auth_pending/auth_committed state is a recovery marker.
      // Do not repeat the Auth write or automatically clear an ambiguous lock.
    }
  } catch (error) {
    if (!writing) await unlock().catch(() => {});
    throw error;
  }
}
module.exports = {resetPin};
