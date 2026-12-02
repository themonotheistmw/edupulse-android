'use strict';

const editableRoles = new Set(['teacher', 'accountant', 'parent']);
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/;
function rejected(status) {
  return Object.assign(new Error('Reset unavailable.'), {status});
}

// All target permissions come from the authoritative role record. No client-selected role is trusted.
async function resetPin({auth, db, token, uid, pin, schoolId, clock = Date.now}) {
  if (typeof uid !== 'string' || !uidPattern.test(uid) || typeof pin !== 'string' || !/^[0-9]{6,12}$/.test(pin) ||
      typeof schoolId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(schoolId)) throw rejected(400);
  const caller = await auth.verifyIdToken(token, true).catch(() => { throw rejected(401); });
  const age = Math.floor(clock() / 1000) - caller.auth_time;
  if (!Number.isFinite(age) || age < 0 || age > 300 || caller.uid === uid) throw rejected(403);
  const read = async path => (await db.ref(path).get()).val();
  if (await read('schools_platform_v1/appConfig/pinResetEnabled') !== true) throw rejected(403);
  const check = async () => {
    const [actor, target, founder, protectedUid, school, user] = await Promise.all([
      read('user_roles/'+caller.uid), read('user_roles/'+uid), read('founders/'+caller.uid),
      read('founders/'+uid), read('schools_platform_v1/schools/'+schoolId+'/status'),
      auth.getUser(uid).catch(() => null)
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
  const now = clock();
  const acquired = await guard.transaction(current => current && current.at > now-60000
    ? undefined : {at:now, by:caller.uid});
  if (!acquired.committed) throw rejected(429);
  const operatorRole = await check();
  const audit = db.ref('schools_platform_v1/schools/'+schoolId+'/auditLogs').push();
  // Remove stale encrypted copies first. No passcode is retained in logs, locks or responses.
  const founders = await read('founders') || {};
  const changes = {};
  for (const [id, active] of Object.entries(founders)) {
    if (active === true) changes['founder_credential_vault_v2/'+id+'/entries/'+uid] = null;
  }
  changes['schools_platform_v1/schools/'+schoolId+'/auditLogs/'+audit.key] =
    {actorUid:caller.uid, role:operatorRole, action:'RESET_LOGIN_PIN_REQUESTED', target:uid, recordedAt:now};
  await db.ref().update(changes);
  await check();
  await auth.updateUser(uid, {password:pin});
  await audit.update({action:'RESET_LOGIN_PIN',recordedAt:clock()});
}
module.exports = {resetPin};
