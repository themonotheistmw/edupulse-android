'use strict';

// Offline RTDB permission checks; confirm using Firebase Emulator before deployment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rules = JSON.parse(fs.readFileSync(path.join(__dirname,'database.rules.json'),'utf8')).rules;
const audit = rules.schools_platform_v1.schools.$schoolId.auditLogs.$logId;
const db = {
  founders:{ founder:true },
  user_roles:{
    teacher:{ schoolId:'ABMT-01', role:'teacher' },
    accountant:{ schoolId:'ABMT-01', role:'accountant' },
    principal:{ schoolId:'ABMT-01', role:'admin' },
    parent:{ schoolId:'ABMT-01', role:'parent' },
    teacherOther:{ schoolId:'OTHER', role:'teacher' }
  },
  schools_platform_v1:{ schools:{ 'ABMT-01':{ status:'Active' } } }
};

class Snap {
  constructor(value) { this.value=value; }
  child(p) { return new Snap(String(p).split('/').reduce((v,k)=>v && typeof v==='object'?v[k]:undefined,this.value)); }
  val() { return this.value===undefined?null:this.value; }
  exists() { return this.value!==undefined && this.value!==null; }
  isString() { return typeof this.value==='string'; }
  isNumber() { return typeof this.value==='number'; }
  hasChildren(keys) { return keys.every((k)=>this.child(k).exists()); }
}

function checked(expr,{uid='teacher',role='teacher',action='SAVE_ATTENDANCE',old=null,after}={}){
  const record=after===undefined?{actorUid:uid,role,action,recordedAt:1000}:after;
  const context=vm.createContext({
    auth:uid?{uid}:null,root:new Snap(db),data:new Snap(old),newData:new Snap(record),$schoolId:'ABMT-01',$logId:'log1'
  });
  vm.runInContext('String.prototype.matches = function(re) { return re.test(this.toString()); }',context);
  return Boolean(vm.runInContext(expr,context));
}

function accepted(args){return checked(audit['.write'],args)&&checked(audit['.validate'],args);}

test('parents, outsiders and unauthenticated users cannot append administrative audit entries',()=>{
  assert.equal(checked(audit['.write'],{uid:'parent',role:'parent'}),false);
  assert.equal(checked(audit['.write'],{uid:'teacherOther'}),false);
  assert.equal(checked(audit['.write'],{uid:null}),false);
  assert.equal(checked(audit['.write'],{old:{existing:true}}),false);
  assert.equal(checked(audit['.write'],{after:null}),false);
  db.schools_platform_v1.schools['ABMT-01'].status='Paused';
  assert.equal(checked(audit['.write']),false);
  db.schools_platform_v1.schools['ABMT-01'].status='Active';
});

test('teacher audit events limited to attendance and marks',()=>{
  for(const action of ['SAVE_ATTENDANCE','SAVE_MARKS'])assert.equal(accepted({action}),true,action);
  for(const action of ['DELETE_STUDENT','CREATE_LOGIN','RECORD_PAYMENT','BULK_CLASS_FEE'])assert.equal(accepted({action}),false,action);
  assert.equal(accepted({uid:'teacher',role:'admin'}),false,'Teacher cannot claim Principal identity');
});

test('accountant audit actions match existing fee and ledger functions',()=>{
  for(const action of ['LEDGER_ENTRY','RECORD_PAYMENT','RECORD_WAIVER','VOID_RECEIPT','BULK_CLASS_FEE','BILL_MONTH']) {
    assert.equal(accepted({uid:'accountant',role:'accountant',action}),true,action);
  }
  assert.equal(accepted({uid:'accountant',role:'accountant',action:'CREATE_LOGIN'}),false);
});

test('Principal and Founder retain authorized audit activity',()=>{
  assert.equal(accepted({uid:'principal',role:'admin',action:'DELETE_STUDENT'}),true);
  assert.equal(accepted({uid:'founder',role:'founder',action:'CREATE_LOGIN'}),true);
});

test('audit entry must carry authenticated actor, real role and a timestamp',()=>{
  assert.equal(accepted({after:{actorUid:'principal',role:'teacher',action:'SAVE_MARKS',recordedAt:1000}}),false);
  assert.equal(accepted({after:{actorUid:'teacher',role:'admin',action:'SAVE_MARKS',recordedAt:1000}}),false);
  assert.equal(accepted({after:{actorUid:'teacher',role:'teacher',action:'SAVE_MARKS',recordedAt:'yesterday'}}),false);
  assert.equal(accepted({action:''}),false);
});

test('existing school UI audit actions remain in the allowed role sets',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','app/src/main/assets/index.html'),'utf8');
  const financial=fs.readFileSync(path.join(__dirname,'..','app/src/main/assets/fee-posting.js'),'utf8');
  for(const action of ['SAVE_ATTENDANCE','SAVE_MARKS','LEDGER_ENTRY','RECORD_PAYMENT','RECORD_WAIVER','VOID_RECEIPT','BULK_CLASS_FEE','BILL_MONTH']){
    assert.ok((html+financial).includes(action),`School app no longer declares ${action}`);
  }
});
