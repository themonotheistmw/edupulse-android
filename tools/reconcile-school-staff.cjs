// EduPulse orphaned login recovery. PREVIEW by default; no live changes without --apply.
// Usage: FIREBASE_DATABASE_URL=... node tools/reconcile-school-staff.cjs --school=ABMT-01
// To inspect individual UIDs privately: add --show-details to the read-only preview.
// Recover an existing account in two steps: verify staff identity, rotate credentials
// and revoke old sessions; activate the role only after old ID tokens expire.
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
const activate=flags.has('--activate');
if(activate&&!apply)throw Error('Activation requires --apply and --confirm='+schoolId);
const COOLDOWN_MS=65*60*1000; // Existing Firebase ID tokens may survive revocation for about one hour.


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
  if(account.disabled&&!activate)throw Error('Authentication account is disabled; inspect before proceeding.');
  if((await db.ref('founders/'+account.uid).get()).val()===true)throw Error('Cannot modify a Founder account.');
  const existing=roleSnapshot[account.uid];
  if(existing?.schoolId && existing.schoolId!==schoolId)throw Error('Account assigned to another school.');
  if(existing?.role && existing.role!==requestedRole)throw Error('Role differs; use a dedicated role-change workflow.');
  if(existing?.role)throw Error('This account already has a role. Do not reset an active staff login through orphan recovery.');
  const backupDir=path.join(os.homedir(),'edupulse-secure-backups');
  fs.mkdirSync(backupDir,{recursive:true,mode:0o700});
  const backupInfo=fs.lstatSync(backupDir);
  if(!backupInfo.isDirectory()||backupInfo.isSymbolicLink()||(backupInfo.mode&0o777)!==0o700||backupInfo.uid!==process.getuid()){
    throw Error('Recovery directory must be a private, owner-controlled directory (mode 0700). Fix permissions before continuing.');
  }
  const stageFile=path.join(backupDir,`staff-recovery-${schoolId}-${account.uid}.json`);
  const identifier=email.split('@')[0].split('.')[2]||'';
  const displayName=args.name||account.displayName||existing?.displayName||identifier||requestedRole;
  const nextRole={...existing,role:requestedRole,schoolId,loginEmail:email,displayName,assignedAt:Date.now()};
  if(!activate){
    // CLI acknowledgment is a guardrail, not proof: Founder must verify the
    // person's identity independently before invoking this privileged script.
    if(args['identity-verified']!==email || !['in-person','trusted-call'].includes(args['verification-method'])){
      throw Error('Verify staff identity independently, then pass --identity-verified='+email+' and --verification-method=in-person (or trusted-call).');
    }
    const stage={schoolId,email,uid:account.uid,role:requestedRole,displayName,
      previousRole:existing||null,operator:owner.uid,verificationMethod:args['verification-method'],status:'preparing',stagedAt:0};
    fs.writeFileSync(stageFile,JSON.stringify(stage,null,2),{mode:0o600,flag:'wx'});
    const audit=db.ref(`schools_platform_v1/schools/${schoolId}/auditLogs`).push();
    const pin=String(randomInt(10000000,100000000));
    try{
      await audit.set({actorUid:owner.uid,actorEmail:FOUNDER,role:'founder',action:'STAGE_STAFF_ROLE_RECOVERY',
        target:account.uid,details:{email,role:requestedRole,verificationMethod:stage.verificationMethod},status:'started',recordedAt:Date.now()});
      // Disable before rotation; no user_roles write occurs during staging.
      await auth.updateUser(account.uid,{disabled:true,password:pin});
      await auth.revokeRefreshTokens(account.uid);
      const revokedAccount=await auth.getUser(account.uid);
      stage.revokedAt=Date.parse(revokedAccount.tokensValidAfterTime||'');
      if(!Number.isFinite(stage.revokedAt))throw Error('Unable to verify Firebase token revocation.');
      stage.stagedAt=Date.now();
      await audit.update({status:'staged',stagedAt:stage.stagedAt});
      stage.status='staged';
      fs.writeFileSync(stageFile,JSON.stringify(stage,null,2),{mode:0o600});
    }catch(err){
      // Fail closed: a disabled account has no new role. Check the stage and Auth before retrying.
      await audit.update({status:'needs_review',failedAt:Date.now(),errorCode:String(err.code||'unknown')}).catch(()=>{});
      throw Error('Recovery staging may be incomplete; inspect the disabled Auth account, audit, and private stage file. '+err.message);
    }
    console.log('ACCOUNT SECURED; ROLE NOT GRANTED. New PIN (share privately with verified staff):',pin);
    console.log('Activate after at least 65 minutes using the same arguments plus --activate --apply --confirm='+schoolId);
    console.log('Private recovery checkpoint:',stageFile);
    return;
  }
  const checkpointInfo=fs.lstatSync(stageFile);
  if(!checkpointInfo.isFile()||checkpointInfo.isSymbolicLink()||(checkpointInfo.mode&0o077)!==0||
     (checkpointInfo.mode&0o600)!==0o600||checkpointInfo.uid!==process.getuid()){
    throw Error('Recovery checkpoint must be a private, owner-controlled regular file (mode 0600). Nothing changed.');
  }
  const stage=JSON.parse(fs.readFileSync(stageFile,'utf8'));
  if(stage.status!=='staged'||stage.schoolId!==schoolId||stage.uid!==account.uid||stage.email!==email||stage.role!==requestedRole){
    throw Error('Recovery checkpoint does not match this exact school, email, UID, and role. Nothing changed.');
  }
  if(Date.now()-stage.stagedAt<COOLDOWN_MS)throw Error('Old Firebase ID tokens may still be valid. Wait at least 65 minutes after staging.');
  const securedAccount=await auth.getUser(account.uid);
  const revokedAt=Date.parse(securedAccount.tokensValidAfterTime||'');
  if(!securedAccount.disabled||!Number.isFinite(revokedAt)||revokedAt<stage.revokedAt){
    throw Error('Account disable/token revocation could not be verified. Leave role unassigned and inspect manually.');
  }
  // A local checkpoint timestamp is not authoritative: enforce the waiting
  // period against Firebase Auth's actual token-revocation timestamp too.
  if(Date.now()-revokedAt<COOLDOWN_MS){
    throw Error('Firebase Auth token revocation is too recent. Wait at least 65 minutes before activation.');
  }
  const currentRole=(await db.ref('user_roles/'+account.uid).get()).val();
  if(currentRole?.role||currentRole?.schoolId&&currentRole.schoolId!==schoolId){
    throw Error('Role changed since staging. Do not overwrite another assignment.');
  }
  const audit=db.ref(`schools_platform_v1/schools/${schoolId}/auditLogs`).push();
  await audit.set({actorUid:owner.uid,actorEmail:FOUNDER,role:'founder',action:'ACTIVATE_VERIFIED_STAFF_LOGIN',
    target:account.uid,details:{email,role:requestedRole},status:'started',recordedAt:Date.now()});
  try{
    // Keep Auth disabled until the linked school role is committed successfully.
    const roleRef=db.ref('user_roles/'+account.uid);
    const result=await roleRef.transaction(current=>{
      if(current?.role||(current?.schoolId&&current.schoolId!==schoolId))return;
      return {...current,...nextRole};
    },undefined,false);
    if(!result.committed)throw Error('Concurrent role assignment detected; inspect before retrying.');
    // Only after assignment succeeds may the verified staff member sign in.
    await auth.updateUser(account.uid,{disabled:false});
    await audit.update({status:'completed',completedAt:Date.now()});
    stage.status='activated';stage.activatedAt=Date.now();
    fs.writeFileSync(stageFile,JSON.stringify(stage,null,2),{mode:0o600});
  }catch(err){
    await audit.update({status:'needs_review',failedAt:Date.now(),errorCode:String(err.code||'unknown')}).catch(()=>{});
    throw Error('Activation needs review. Inspect Auth and user_roles for this UID before retrying: '+err.message);
  }
  console.log('VERIFIED STAFF ROLE ACTIVATED:',JSON.stringify({schoolId,email,uid:account.uid,role:requestedRole}));
  console.log('Protected Founder login and student records unchanged.');
 }finally{await deleteApp(app);}
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
