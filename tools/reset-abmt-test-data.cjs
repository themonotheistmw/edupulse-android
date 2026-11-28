// One-school test-data reset. Default is a read-only preview.
// Requires firebase-admin and existing Firebase Admin credentials.
// Usage: FIREBASE_DATABASE_URL=https://... node tools/reset-abmt-test-data.cjs
// Apply only after inspecting preview:
// FIREBASE_DATABASE_URL=https://... node tools/reset-abmt-test-data.cjs --apply --confirm=ABMT-01
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getAuth } = require('firebase-admin/auth');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const SCHOOL = 'ABMT-01';
const OWNER_EMAIL = 'mehrajwani771@gmail.com'; // Owner identity must also match Firebase Auth UID and school or Founder role.
const OWNER_NAME = 'Mehraj Hasan Wani';
const fields = ['payments', 'billedMonths', 'feeCharges', 'feeReceipts', 'receipts', 'feeLedger'];
const feeFields = ['feeBalance', 'totalPaid', 'lastFeeEntry', 'lastPaymentAmount',
  'lastPaymentDate', 'lastReceiptNo', 'feeStatus', 'monthlyFee', 'transportFee'];

// Firebase may return identical objects with a different property iteration order.
// Compare canonical representations so a genuine data change still aborts the reset.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}
function fingerprint(value) { return JSON.stringify(canonical(value)); }

async function warmTransactionCache(ref) {
  return new Promise((resolve, reject) => {
    let done = false;
    let timer;
    const listener = snap => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(() => ref.off('value', listener));
    };
    timer = setTimeout(() => {
      if (done) return;
      done = true;
      ref.off('value', listener);
      reject(Error('Timed out loading school data into transaction cache.'));
    }, 15000);
    ref.on('value', listener, err => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      ref.off('value', listener);
      reject(err);
    });
  });
}

async function main() {
  const apply = process.argv.includes('--apply');
  if (apply && !process.argv.includes('--confirm=' + SCHOOL)) throw Error('Explicit --confirm=ABMT-01 is required.');
  if (!process.env.FIREBASE_DATABASE_URL) throw Error('FIREBASE_DATABASE_URL is required.');
  // Deliberately reject the placeholder rather than risk choosing an account by display name.
  if (apply && OWNER_EMAIL.endsWith('.invalid')) throw Error('Configure and verify OWNER_EMAIL first.');
  const app = initializeApp({ databaseURL: process.env.FIREBASE_DATABASE_URL });
  try {
    const db = getDatabase(app), auth = getAuth(app);
    const schoolRef = db.ref('schools_platform_v1/schools/' + SCHOOL);
    const [schoolSnap, rolesSnap, founderSnap] = await Promise.all([
      schoolRef.once('value'), db.ref('user_roles').once('value'), db.ref('founders').once('value')
    ]);
    const school = schoolSnap.val();
    if (!school) throw Error('School not found: ' + SCHOOL);
    const roles = rolesSnap.val() || {};
    const founders = founderSnap.val() || {};
    let ownerUid = null;
    if (!OWNER_EMAIL.endsWith('.invalid')) {
      const user = await auth.getUserByEmail(OWNER_EMAIL);
      ownerUid = user.uid;
      if (founders[ownerUid] !== true && roles[ownerUid]?.schoolId !== SCHOOL)
        throw Error('Owner has no Founder or ABMT school role; refusing cleanup.');
    }
    const staff = school.staff || {};
    const staffKeep = Object.entries(staff).filter(([key, member]) =>
      member && (member.uid === ownerUid || (member.name || '').trim().toLowerCase() === OWNER_NAME.toLowerCase()));
    if (staffKeep.length > 1) throw Error('More than one matching staff profile: review manually.');
    const ownerProfileCreated = staffKeep.length === 0;
    if (ownerProfileCreated && ownerUid) staffKeep.push(['owner_' + ownerUid, {
      id: 'owner_' + ownerUid, uid: ownerUid, email: OWNER_EMAIL, name: OWNER_NAME,
      roleTitle: 'Admin / Accountant / Teacher', baseSalary: 0, status: 'Active'
    }]);
    const staffRemove = Object.keys(staff).filter(key => !staffKeep.some(([keep]) => keep === key));
    const roleRemove = Object.entries(roles).filter(([uid, role]) =>
      uid !== ownerUid && role?.schoolId === SCHOOL && ['teacher', 'accountant', 'admin'].includes(role.role))
      .map(([uid]) => uid);
    const students = school.students || {};
    const plan = {
      school:SCHOOL, ownerUid: ownerUid || '(email not configured)', retainedStaff:staffKeep.map(([key])=>key), ownerProfileCreated,
      staffProfilesToRemove:staffRemove, schoolRoleUidsToRevoke:roleRemove,
      recordCollectionsToClear:fields.filter(k => school[k] != null),
      pupilCount:Object.keys(students).length, pupilsWithFeeFields:Object.values(students).filter(s =>
        s && feeFields.some(k => Object.prototype.hasOwnProperty.call(s,k))).length,
      receiptCounterReset: school.receiptCounter != null,
      classTeacherAssignmentsToClear: Object.keys(school.classTeachers || {}),
      preserves: ['Firebase Auth users', 'founders', 'owner user_roles', 'students', 'attendance', 'marks']
    };
    console.log(JSON.stringify(plan,null,2));
    if (process.argv.includes('--revoke-roles')) {
      if (!apply) {
        console.log('READ-ONLY role revocation preview. Nothing changed.');
        return;
      }
      if (!ownerUid || founders[ownerUid] !== true) throw Error('Verified Founder UID required for role revocation.');
      const backupDir = path.join(os.homedir(), 'edupulse-secure-backups');
      fs.mkdirSync(backupDir, { recursive:true, mode:0o700 });
      const backupFile = path.join(backupDir, SCHOOL + '-roles-before-revoke-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
      fs.writeFileSync(backupFile, JSON.stringify({schoolCode:SCHOOL, ownerUid, affectedRoles:Object.fromEntries(roleRemove.map(uid=>[uid,roles[uid]]))}, null, 2), {encoding:'utf8',flag:'wx',mode:0o600});
      console.log('Private role backup saved to', backupFile);
      let revoked = 0, conflicts = 0;
      for (const uid of roleRemove) {
        const ref = db.ref('user_roles/' + uid);
        const before = roles[uid];
        const stop = await warmTransactionCache(ref);
        try {
          const result = await ref.transaction(current => fingerprint(current) === fingerprint(before) ? null : undefined, undefined, false);
          if (result.committed) revoked++;
          else { conflicts++; console.error('MANUAL REVIEW REQUIRED: role changed before revoke:', uid); }
        } finally { stop(); }
      }
      console.log('Role revocation result:', JSON.stringify({revoked,conflicts,ownerPreserved:true}));
      if (conflicts) process.exitCode=1;
      return;
    }
    if (process.argv.includes('--diagnose-transaction')) {
      let observed = '(callback did not run)';
      const stop = await warmTransactionCache(schoolRef);
      try {
        await schoolRef.transaction(current => {
          observed = current == null ? 'no cached data' : fingerprint(current) === fingerprint(school) ? 'same snapshot' : 'different snapshot';
          return; // Always abort. This mode performs no database write.
        }, undefined, false);
      } finally { stop(); }
      console.log('READ-ONLY transaction diagnosis:', observed);
    }
    if (!apply) { console.log('READ-ONLY PREVIEW. Nothing changed.'); return; }
    if (!ownerUid) throw Error('Verified owner UID required.');
    if (staffKeep.length !== 1) throw Error('Exactly one owner staff profile must be retained or prepared.');
    const backupDir = path.join(os.homedir(), 'edupulse-secure-backups');
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    const backupFile = path.join(backupDir, SCHOOL + '-before-test-reset-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
    fs.writeFileSync(backupFile, JSON.stringify({ schoolCode:SCHOOL, school, affectedRoles:Object.fromEntries(roleRemove.map(uid => [uid, roles[uid]])), ownerUid }, null, 2), { encoding:'utf8', flag:'wx', mode:0o600 });
    console.log('Private pre-reset backup saved to', backupFile);
    const stopSchoolListener = await warmTransactionCache(schoolRef);
    let result;
    try {
      result = await schoolRef.transaction(current => {
      if (fingerprint(current) !== fingerprint(school)) return; // abort on actual concurrent edit
      for (const key of fields) delete current[key];
      current.receiptCounter = 100;
      current.staff = Object.fromEntries(staffKeep);
      current.classTeachers = {}; // all old assignments must be reissued against verified accounts
      for (const pupil of Object.values(current.students || {})) {
        if (!pupil || typeof pupil !== 'object') continue;
        for (const key of feeFields) delete pupil[key];
        pupil.feeBalance = 0;
        pupil.totalPaid = 0;
        pupil.monthlyFee = 0;
        pupil.transportFee = 0;
        pupil.feeStatus = 'Cleared';
      }
      return current;
      }, undefined, false);
    } finally { stopSchoolListener(); }
    if (!result.committed) {
      const latest = (await schoolRef.once('value')).val();
      throw Error(fingerprint(latest) === fingerprint(school)
        ? 'Transaction aborted without a detected school change; no reset was applied. Contact support before retrying.'
        : 'School data changed during the transaction; no reset was applied. Preview again.');
    }
    // Disable staff/accountant/admin roles from this school without deleting Auth identities.
    for (const uid of roleRemove) {
      const ref = db.ref('user_roles/' + uid);
      const before = roles[uid];
      const tx = await ref.transaction(current =>
        JSON.stringify(current) === JSON.stringify(before) ? null : undefined,undefined,false);
      if (!tx.committed) console.error('MANUAL REVIEW REQUIRED: role changed before revoke:', uid);
    }
    console.log('School test-data reset committed. Owner Auth user was not deleted.');
  } finally { await deleteApp(app); }
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
