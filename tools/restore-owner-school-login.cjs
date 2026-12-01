// Restore the ABMT school-admin login for the verified Founder.
// Run in authenticated Cloud Shell. Never send the printed PIN in chat.
// FIREBASE_DATABASE_URL=... node tools/restore-owner-school-login.cjs --apply --confirm=ABMT-01
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getAuth } = require('firebase-admin/auth');
const { randomInt } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const SCHOOL='ABMT-01';
const OWNER='mehrajwani771@gmail.com';
const LOGIN='admin.abmt01@edupulse.app';
const NAME='Mehraj Hasan Wani';
async function main() {
  if (!process.env.FIREBASE_DATABASE_URL) throw Error('FIREBASE_DATABASE_URL missing.');
  const apply=process.argv.includes('--apply');
  if (apply && !process.argv.includes('--confirm='+SCHOOL)) throw Error('Explicit school confirmation required.');
  const app=initializeApp({projectId:'edupulse-mw',databaseURL:process.env.FIREBASE_DATABASE_URL});
  try {
    const auth=getAuth(app), db=getDatabase(app);
    const owner=await auth.getUserByEmail(OWNER);
    if ((await db.ref('founders/'+owner.uid).get()).val() !== true) throw Error('Owner email is not verified as registered Founder.');
    const school=(await db.ref('schools_platform_v1/schools/'+SCHOOL).get()).val();
    if (!school) throw Error('School not found.');
    let account=null;
    try { account=await auth.getUserByEmail(LOGIN); }
    catch(e) { if (e.code !== 'auth/user-not-found') throw e; }
    if (account?.uid===owner.uid) throw Error('Refusing to modify Founder authentication.');
    const oldRole=account ? (await db.ref('user_roles/'+account.uid).get()).val() : null;
    if (oldRole?.schoolId && oldRole.schoolId!==SCHOOL) throw Error('Existing login belongs to another school.');
    if (oldRole?.role && oldRole.role!=='admin') throw Error('Existing account has a different role; use verified role migration, not admin login restoration.');
    console.log(JSON.stringify({school:SCHOOL,founderVerified:true,schoolLogin:LOGIN,
      existingAuthAccount:!!account,existingRole:oldRole?.role||null,
      action:account?'reset school-admin passcode and restore role':'create school-admin login and role',
      founderPasswordUnchanged:true},null,2));
    if (!apply) { console.log('READ-ONLY PREVIEW. Nothing changed.'); return; }
    const backupDir=path.join(os.homedir(),'edupulse-secure-backups');
    fs.mkdirSync(backupDir,{recursive:true,mode:0o700});
    const backupFile=path.join(backupDir,SCHOOL+'-admin-login-before-reset-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');
    fs.writeFileSync(backupFile,JSON.stringify({ownerUid:owner.uid,school:SCHOOL,schoolLogin:LOGIN,oldUid:account?.uid||null,oldRole},null,2),{encoding:'utf8',flag:'wx',mode:0o600});
    const pin=String(randomInt(10000000,100000000));
    const updated=account ? await auth.updateUser(account.uid,{password:pin,disabled:false})
      : await auth.createUser({email:LOGIN,password:pin,emailVerified:true,displayName:NAME});
    await db.ref('user_roles/'+updated.uid).set({role:'admin',schoolId:SCHOOL,displayName:NAME,assignedAt:Date.now()});
    console.log('SCHOOL ADMIN LOGIN READY. Founder authentication was not modified.');
    console.log('School Code:',SCHOOL);
    console.log('Role: Admin / Principal (includes school management functions)');
    console.log('Login identifier: School Code (Admin option)');
    console.log('New one-time passcode:',pin);
    console.log('Save this PIN privately now. It cannot be retrieved later.');
  } finally { await deleteApp(app); }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
