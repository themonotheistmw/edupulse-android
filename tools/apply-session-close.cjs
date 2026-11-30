// Run with the project's existing Firebase Admin credentials and firebase-admin installed.
const { createHash } = require('node:crypto');
const { prepareSessionClose, commitSessionClose, sessionFingerprintInput } = require('../founder/web/session-close.js');

async function apply(code, databaseURL, { execute = false, deps = {} } = {}) {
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
    if (!execute) {
      console.log('DRY RUN ONLY:', code, plan.ending, 'to', plan.next, '—', Object.keys(plan.choices).length, 'reviewed pupils. No school records changed.');
      return { applied: false, schoolCode: code, ending: plan.ending, next: plan.next };
    }
    const tx = await commitSessionClose(school,baseline,reviewed);
    if (!tx.committed) throw Error('School records changed during the close. Review again.');
    console.log('Archived',plan.ending,'and opened',plan.next,'for',code);
    return { applied: true, schoolCode: code, ending: plan.ending, next: plan.next };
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
module.exports = { apply };
