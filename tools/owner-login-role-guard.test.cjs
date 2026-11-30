'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const script=fs.readFileSync(path.join(__dirname,'restore-owner-school-login.cjs'),'utf8');

test('Owner school-admin restoration refuses to promote an existing teacher account',async()=>{
  const changes=[],errors=[];
  const db={ref:key=>({async get(){
    const value=key==='founders/owner-uid'?true:
      key==='schools_platform_v1/schools/ABMT-01'?{status:'Active'}:
      key==='user_roles/staff-uid'?{role:'teacher',schoolId:'ABMT-01'}:null;
    return {val:()=>value};
  },async set(){changes.push('role-write');}})};
  const auth={async getUserByEmail(email){return email==='mehrajwani771@gmail.com'?
    {uid:'owner-uid'}:{uid:'staff-uid',email};},
    async updateUser(){changes.push('auth-update');}};
  const process={argv:['node','restore-owner-school-login.cjs','--apply','--confirm=ABMT-01'],
    env:{FIREBASE_DATABASE_URL:'https://example.invalid'},exitCode:0};
  const fakeRequire=id=>{
    if(id==='firebase-admin/app')return {initializeApp:()=>({}),deleteApp:async()=>{}};
    if(id==='firebase-admin/database')return {getDatabase:()=>db};
    if(id==='firebase-admin/auth')return {getAuth:()=>auth};
    if(id==='node:crypto')return {randomInt:()=>12345678};
    if(id==='node:fs')return {mkdirSync(){},writeFileSync(){changes.push('backup');}};
    if(id==='node:path')return path;
    if(id==='node:os')return {homedir:()=>'/private'};
    throw Error('Unexpected require '+id);
  };
  await vm.runInNewContext(script,{require:fakeRequire,process,console:{log(){},error:message=>errors.push(message)}});
  assert.equal(process.exitCode,1);
  assert.match(errors.join(' '),/different role/);
  assert.deepEqual(changes,[]);
});
