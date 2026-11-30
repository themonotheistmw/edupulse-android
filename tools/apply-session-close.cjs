// Run with the project's existing Firebase Admin credentials and firebase-admin installed.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prepareSessionClose, commitSessionClose, sessionFingerprintInput } = require('../founder/web/session-close.js');
const { verifySessionBackup } = require('./verify-session-backup.cjs');

function summarizeReviewedSession(baseline, reviewed, plan) {
  const pupils = Object.keys(baseline.students || {});
  const nextPupils = Object.keys(reviewed.students || {});
  if (pupils.length !== nextPupils.length || pupils.some(id => !Object.hasOwn(reviewed.students, id))) {
    throw Error('Year-end review changed the student roster. No changes applied.');
  }
  for (const id of pupils) {
    const before = baseline.students[id], after = reviewed.students[id];
    if (!Object.is(before.feeBalance, after.feeBalance) || !Object.is(before.totalPaid, after.totalPaid)) {
      throw Error('Year-end review modified a pupil fee balance or payment total. No changes applied.');
    }
  }
  if (sessionFingerprintInput(baseline.payments || {}) !== sessionFingerprintInput(reviewed.payments || {}) ||
      sessionFingerprintInput(baseline.billedMonths || {}) !== sessionFingerprintInput(reviewed.billedMonths || {})) {
    throw Error('Year-end review modified historical payments or billed months. No changes applied.');
  }
  const outcomes = { Promote: 0, Retain: 0, Graduate: 0, Transfer: 0 };
  for (const choice of Object.values(plan.choices)) outcomes[choice]++;
  return { pupils: pupils.length, outcomes, financesPreserved: true };
}

async function apply(code, databaseURL, { execute = false, deps = {}, backupDir } = {}) {
  if (!code || /[.#$/\[\]]/.test(code) || !databaseURL) throw Error('Provide the school code and FIREBASE_DATABASE_URL.');
  const { initializeApp, deleteApp } = deps.app || require('firebase-admin/app');
  const { getDatabase } = deps.database || require('firebase-admin/database');
  const app = initializeApp({ databaseURL });
  try {
    const db = getDatabase(app);
    const plan = (await db.ref('sessionCloseRequests/' + code).once('value')).val();
    if (!plan || (await db.ref('founders/' + plan.actor).once('value')).val() !== true) throw Error('A current Founder must submit a reviewed plan.');
    const school = db.ref('schools_platform_v1/schools/' + code);
    const baseline = (await school.once('value')).val();
    const hash = createHash('sha256').update(sessionFingerprintInput(baseline)).digest('hex');
    if (hash !== plan.hash) throw Error('School records changed. Preview and submit again.');
    const reviewed = prepareSessionClose(baseline,plan.ending,plan.next,plan.last,plan.choices,plan.classes,plan.actor,Date.now());
    const summary = summarizeReviewedSession(baseline, reviewed, plan);
    console.log('Reviewed year-end summary:', JSON.stringify(summary));
    if (!execute) {
      console.log('DRY RUN ONLY:', code, plan.ending, 'to', plan.next, '—', Object.keys(plan.choices).length, 'reviewed pupils. No school records changed.');
      return { applied: false, schoolCode: code, ending: plan.ending, next: plan.next };
    }
    const directory = backupDir || path.join(os.homedir(), 'edupulse-secure-backups');
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const directoryInfo = fs.statSync(directory);
    if (!directoryInfo.isDirectory() || (directoryInfo.mode & 0o077)) throw Error('Year-end backup directory must be private (0700). No school records changed.');
    const safeName = text => String(text).replace(/[^A-Za-z0-9_-]/g, '_');
    const backupPath = path.join(directory, `session-close_${safeName(code)}_${safeName(plan.ending)}_${Date.now()}.json`);
    fs.writeFileSync(backupPath, JSON.stringify({ formatVersion: 1, schoolCode: code, savedAt: new Date().toISOString(), school: baseline, plan }, null, 2), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    verifySessionBackup(backupPath, code, hash);
    console.log('Private pre-close backup saved:', backupPath);
    const currentPlan = (await db.ref('sessionCloseRequests/' + code).once('value')).val();
    if (sessionFingerprintInput(currentPlan) !== sessionFingerprintInput(plan)) {
      throw Error('The Founder changed or withdrew the year-end plan. No records changed; submit a fresh preview.');
    }
    if ((await db.ref('founders/' + plan.actor).once('value')).val() !== true) {
      throw Error('The plan author no longer has Founder access. No records changed.');
    }
    const tx = await commitSessionClose(school,baseline,reviewed);
    if (!tx.committed) throw Error('School records changed during the close. Review again.');
    console.log('Archived',plan.ending,'and opened',plan.next,'for',code);
    return { applied: true, schoolCode: code, ending: plan.ending, next: plan.next, backupPath };
  } finally {
    await deleteApp(app);
  }
}
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length > 2 || (args[1] && args[1] !== '--apply')) {
    console.error('Usage: node tools/apply-session-close.cjs SCHOOL_CODE [--apply] (default: dry run)');
    process.exitCode = 1;
  } else {
    apply(args[0], process.env.FIREBASE_DATABASE_URL, { execute: args[1] === '--apply' })
      .catch(e => { console.error(e.message); process.exitCode = 1; });
  }
}
module.exports = { apply, summarizeReviewedSession };
