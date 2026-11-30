'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, 'delete-school-admin.cjs'), 'utf8');

async function execute(changeRoleBeforeCommit = false) {
  const actions = [], errors = [];
  const role = {role:'admin',schoolId:'ABMT-01',loginEmail:'admin.abmt01.mehraj@edupulse.app'};
  let currentRole = {...role};
  const request = {status:'pending',founderUid:'founder-uid',targetUid:'admin-uid',
    schoolId:'ABMT-01',targetEmail:role.loginEmail,createdAt:Date.now()};
  const db = {ref(key) {return {
    async get() {
      const value = key === 'admin_deletion_requests/request-uid' ? request
        : key === 'founders/founder-uid' ? true
        : key === 'founders/admin-uid' ? false
        : key === 'schools_platform_v1/schools/ABMT-01' ? {status:'Active'}
        : key === 'user_roles/admin-uid' ? currentRole
        : key === 'user_roles' ? {'admin-uid':currentRole,'other-admin':{role:'admin',schoolId:'ABMT-01'}} : null;
      return {val:()=>value,exists:()=>value!=null};
    },
    child() { return {async transaction(update){const next=update(request.status);
      if(next===undefined)return {committed:false};request.status=next;return {committed:true};},
      async set(value){request.status=value;}}; },
    async transaction(update) {
      if (changeRoleBeforeCommit) currentRole={...currentRole,displayName:'Changed during deletion'};
      const next = update(currentRole);
      if(next===undefined)return {committed:false};
      currentRole=next;actions.push('role-removed');return {committed:true};
    },
    async set(){actions.push('audit-started');},
    async update(data){if(key.startsWith('admin_deletion_audit/'))actions.push('audit-'+data.status);},
    async remove(){actions.push('vault-removed');}
  };}};
  const auth = {
    async getUserByEmail(){return {uid:'founder-uid'};},
    async getUser(){return {uid:'admin-uid',email:role.loginEmail};},
    async revokeRefreshTokens(){actions.push('tokens-revoked');},
    async deleteUser(){actions.push('auth-deleted');}
  };
  const process = {argv:['node','delete-school-admin.cjs','request-uid','--apply','--confirm=DELETE'],
    env:{FIREBASE_DATABASE_URL:'https://example.invalid'},exitCode:0};
  const requireMock = id => {
    if(id==='firebase-admin/app')return {initializeApp:()=>({}),deleteApp:async()=>{}};
    if(id==='firebase-admin/database')return {getDatabase:()=>db};
    if(id==='firebase-admin/auth')return {getAuth:()=>auth};
    if(id==='node:crypto')return {randomUUID:()=> 'operation-uid'};
    throw Error('Unexpected require: '+id);
  };
  await vm.runInNewContext(script,{require:requireMock,process,Date,JSON,
    console:{log(){},error:message=>errors.push(message)}});
  return {actions,errors,process,currentRole};
}

test('Deletion strips role and revokes tokens before the administrator Auth account is removed', async () => {
  const {actions,process,currentRole}=await execute();
  assert.equal(process.exitCode,0);
  assert.equal(currentRole,null);
  assert.ok(actions.indexOf('role-removed')<actions.indexOf('tokens-revoked'));
  assert.ok(actions.indexOf('tokens-revoked')<actions.indexOf('auth-deleted'));
  assert.ok(actions.includes('vault-removed'));
});

test('A changed administrator role aborts deletion without touching Authentication', async () => {
  const {actions,process,currentRole}=await execute(true);
  assert.equal(process.exitCode,1);
  assert.equal(currentRole.displayName,'Changed during deletion');
  assert.ok(!actions.includes('auth-deleted'));
  assert.ok(!actions.includes('tokens-revoked'));
});
