'use strict';
// Read-only preflight for a clean release; never prints account identifiers or pupil data.
const {initializeApp,applicationDefault,deleteApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getDatabase}=require('firebase-admin/database');
async function main(){
  if(process.env.FIREBASE_AUTH_EMULATOR_HOST||process.env.FIREBASE_DATABASE_EMULATOR_HOST)throw Error('Use the intended live project for the inventory.');
  if(process.env.GOOGLE_CLOUD_PROJECT!=='edupulse-mw')throw Error('Explicitly select GOOGLE_CLOUD_PROJECT=edupulse-mw.');
  const app=initializeApp({credential:applicationDefault(),projectId:'edupulse-mw',databaseURL:'https://edupulse-mw-default-rtdb.asia-southeast1.firebasedatabase.app'});
  try{
    const db=getDatabase(app),auth=getAuth(app);
    const root=await db.ref().get();
    const founderIds=new Set();
    root.child('founders').forEach(s=>{if(s.val()===true)founderIds.add(s.key);});
    const roles=root.child('user_roles'),schoolIds=new Set(),roots={};
    root.child('schools_platform_v1/schools').forEach(s=>{schoolIds.add(s.key);});
    root.forEach(s=>{roots[s.key]={directChildren:s.numChildren(),exists:s.exists()};});
    let founders=0,nonFounders=0,linked=0,unclassified=0;
    let token;
    do{
      const page=await auth.listUsers(1000,token);
      for(const user of page.users){
        if(founderIds.has(user.uid)){founders++;continue;}
        nonFounders++;
        const role=roles.child(user.uid).val();
        if(role&&schoolIds.has(role.schoolId))linked++;
        else unclassified++;
      }
      token=page.pageToken;
    }while(token);
    const report={project:'edupulse-mw',readOnly:true,schools:schoolIds.size,founderMarkers:founderIds.size,founderAuthAccounts:founders,nonFounderAuthAccounts:nonFounders,schoolLinkedAuthAccounts:linked,unclassifiedAuthAccounts:unclassified,rootCounts:roots,platformConfigPresent:root.child('schools_platform_v1/appConfig').exists(),readyForResetPlanning:founders>0&&founders===founderIds.size&&unclassified===0};
    console.log(JSON.stringify(report,null,2));
    if(!report.readyForResetPlanning)process.exitCode=2;
  }finally{await deleteApp(app);}
}
main().catch(e=>{console.error('Inventory failed; no data was modified.',e.code||'CHECK_ACCESS');process.exitCode=1;});
