// EduPulse orphaned login recovery. PREVIEW by default; no live changes without --apply.
// Usage: FIREBASE_DATABASE_URL=... node tools/reconcile-school-staff.cjs --school=ABMT-01
// To inspect individual UIDs privately: add --show-details to the read-only preview.
// Recover an existing named admin/teacher/accountant account with its verified UID:
// ... --school=ABMT-01 --email=admin.abmt01.name@edupulse.app --role=admin --uid=UID --apply --confirm=ABMT-01
// Optional --reset-pin prints a random new PIN privately in Cloud Shell.
'use strict';
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getDatabase}=require('firebase-admin/database');
const {randomInt}=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {expectedRole}=require('./staff-login-identity.cjs');

const PROJECT='edupulse-mw';
const FOUNDER='mehrajwani771@gmail.com';
const args=Object.fromEntries(process.argv.slice(2).filter(x=>x.startsWith('--')&&x.includes('=')).map(x=>{const i=x.indexOf('=');return[x.slice(2,i),x.slice(i+1)];}));
const flags=new Set(process.argv.slice(2));
const schoolId=args.school;
if(!schoolId || !/^[A-Za-z0-9_-]{2,40}$/.test(schoolId))throw Error('Pass --school=ABMT-01 (or another exact school ID).');
if(!process.env.FIREBASE_DATABASE_URL)throw Error('Set FIREBASE_DATABASE_URL.');
const apply=flags.has('--apply');
if(apply && args.confirm!==schoolId)throw Error('Apply requires --confirm='+schoolId);


async function main(){
 const app=initializeApp({projectId:PROJECT,databaseURL:process.env.FIREBASE_DATABASE_URL});
 try{
  const auth=getAuth(app),db=getDatabase(app);
  const owner=await auth.getUserByEmail(FOUNDER);
  if((await db.ref('founders/'+owner.uid).get()).val()!==true)throw Error('Protected Founder verification failed.');
  if(!(await db.ref(`schools_platform_v1/schools/${schoolId}`).get()).exists())throw Error('School not found.');
  const roleSnapshot=(await db.ref('user_roles').get()).val()||{};
  if(!apply){
    const found=[];let token;
    do{
      const page=await auth.listUsers(1000,token);
      for(const user of page.users){
        const role=expectedRole(user.email||'',schoolId);if(!role)continue;
        const current=roleSnapshot[user.uid];
        found.push({email:user.email,uid:user.uid,authDisabled:!!user.disabled,expectedRole:role,
          databaseRole:current?.role||null,assignedSchool:current?.schoolId||null,
          status:!current?'MISSING_ROLE':current.schoolId!==schoolId?'OTHER_SCHOOL':current.role!==role?'ROLE_MISMATCH':'READY'});
      }
      token=page.pageToken;
    }while(token);
    const counts={READY:0,MISSING_ROLE:0,OTHER_SCHOOL:0,ROLE_MISMATCH:0};
    found.forEach(record=>{counts[record.status]++;});
    console.log(JSON.stringify({schoolId,founderVerified:true,totalStaffAuthAccounts:found.length,counts,studentRecordsUnchanged:true},null,2));
    if(flags.has('--show-details')) console.log(JSON.stringify({staffLogins:found},null,2));
    else console.log('Use --show-details only in your private Cloud Shell to see emails and UIDs for recovery.');
    console.log('READ-ONLY PREVIEW. Nothing changed.');return;
  }
  const email=String(args.email||'').toLowerCase();
  const requestedRole=args.role, requestedUid=args.uid;
  if(!['admin','teacher','accountant'].includes(requestedRole)||expectedRole(email,schoolId)!==requestedRole)throw Error('Role does not match school login naming.');
  if(!requestedUid||!/^[A-Za-z0-9_-]{8,128}$/.test(requestedUid))throw Error('Pass the exact UID from the preview using --uid=...');
  if(email===FOUNDER||requestedUid===owner.uid)throw Error('Founder account is protected.');
  const account=await auth.getUserByEmail(email);
  if(account.uid!==requestedUid)throw Error('UID mismatch. Preview again.');
  if(account.disabled)throw Error('Authentication account is disabled; inspect before proceeding.');
  if((await db.ref('founders/'+account.uid).get()).val()===true)throw Error('Cannot modify a Founder account.');
  const existing=roleSnapshot[account.uid];
  if(existing?.schoolId && existing.schoolId!==schoolId)throw Error('Account assigned to another school.');
  if(existing?.role && existing.role!==requestedRole)throw Error('Role differs; use a dedicated role-change workflow.');
  const backupDir=path.join(os.homedir(),'edupulse-secure-backups');
  fs.mkdirSync(backupDir,{recursive:true,mode:0o700});
  const backupFile=path.join(backupDir,`staff-role-${schoolId}-${Date.now()}.json`);
  fs.writeFileSync(backupFile,JSON.stringify({schoolId,email,uid:account.uid,previousRole:existing||null,operator:owner.uid},null,2),{mode:0o600,flag:'wx'});
  const identifier=email.split('@')[0].split('.')[2]||'';
  const displayName=args.name||account.displayName||existing?.displayName||identifier||requestedRole;
  const nextRole={...existing,role:requestedRole,schoolId,loginEmail:email,displayName,assignedAt:Date.now()};
  const audit=db.ref(`schools_platform_v1/schools/${schoolId}/auditLogs`).push();
  await audit.set({actorUid:owner.uid,actorEmail:FOUNDER,role:'founder',action:'RESTORE_EXISTING_STAFF_LOGIN',target:account.uid,
    details:{email,role:requestedRole,pinResetRequested:flags.has('--reset-pin')},status:'started',recordedAt:Date.now()});
  let pin;
  try{
    await db.ref('user_roles/'+account.uid).set(nextRole);
    if(flags.has('--reset-pin')){
      pin=String(randomInt(10000000,100000000));
      await auth.updateUser(account.uid,{password:pin});
    }
    await audit.update({status:'completed',completedAt:Date.now()});
  }catch(err){
    await audit.update({status:'needs_review',failedAt:Date.now(),errorCode:String(err.code||'unknown')});
    throw Error('Role recovery may be partially complete. Check the audit and role before retrying: '+err.message);
  }
  console.log('EXISTING ACCOUNT ROLE RESTORED:',JSON.stringify({schoolId,email,uid:account.uid,role:requestedRole}));
  if(pin)console.log('NEW ONE-TIME SCHOOL PIN (SAVE PRIVATELY):',pin);
  else console.log('Password unchanged. If forgotten, use a separately approved PIN reset.');
  console.log('Protected Founder login and student records unchanged.');
 }finally{await deleteApp(app);}
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
