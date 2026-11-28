// Run with the project's existing Firebase Admin credentials and firebase-admin installed.
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { createHash } = require('node:crypto');
const { prepareSessionClose, commitSessionClose, sessionFingerprintInput } = require('../founder/web/session-close.js');

async function apply(code, databaseURL) {
  if (!code || /[.#$/\[\]]/.test(code) || !databaseURL) throw Error('Provide the school code and FIREBASE_DATABASE_URL.');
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
    const tx = await commitSessionClose(school,baseline,reviewed);
    if (!tx.committed) throw Error('School records changed during the close. Review again.');
    console.log('Archived',plan.ending,'and opened',plan.next,'for',code);
  } finally {
    await deleteApp(app);
  }
}
apply(process.argv[2],process.env.FIREBASE_DATABASE_URL).catch(e=>{console.error(e.message);process.exitCode=1;});
