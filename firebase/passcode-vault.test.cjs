const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');

let data=null;
function ref(path='') {
  return {
    async get() { const v=path.split('/').filter(Boolean).reduce((o,k)=>o?.[k],data); return {val:()=>v??null}; },
    child(k) { return ref(path+'/'+k); },
    async set(value) {
      const keys=path.split('/').filter(Boolean);
      let cur=data;
      for(let i=0;i<keys.length-1;i++) cur=cur[keys[i]]??={};
      cur[keys.at(-1)]=value;
    },
    async remove() {
      const keys=path.split('/').filter(Boolean);
      let cur=data;
      for(let i=0;i<keys.length-1;i++) cur=cur[keys[i]];
      delete cur[keys.at(-1)];
    },
    async transaction(fn) {
      const current=(await this.get()).val();
      const next=fn(current);
      if(next===undefined)return {committed:false};
      if(path==='founder_credential_vault_v2/founder1') data={founder_credential_vault_v2:{founder1:next}};
      else await this.set(next);
      return {committed:true,snapshot:{val:()=>next}};
    }
  };
}
const context=vm.createContext({
  crypto:webcrypto,TextEncoder,TextDecoder,
  btoa:bytes=>Buffer.from(bytes,'binary').toString('base64'),
  atob:bytes=>Buffer.from(bytes,'base64').toString('binary')
});
vm.runInContext(fs.readFileSync('founder/web/passcode-vault.js','utf8')+';globalThis.vaultApi=FounderPasscodeVault',context);
(async()=>{
  const db={ref};
  const a=await context.vaultApi.unlock(db,'founder1','long private phrase');
  await a.save('staff1','12345678');
  assert.equal(data.founder_credential_vault_v2.founder1.entries.staff1.data.includes('12345678'),false);
  const b=await context.vaultApi.unlock(db,'founder1','long private phrase');
  assert.equal((await b.list()).staff1.passcode,'12345678');
  await assert.rejects(context.vaultApi.unlock(db,'founder1','wrong long phrase'),/Wrong vault passphrase/);
  assert.equal(await a.save('staff1','654321',{onlyIfEmpty:true}),false);
  assert.equal((await b.list()).staff1.passcode,'12345678');
  assert.equal(await a.save('new','654321',{onlyIfEmpty:true}),true);
  assert.equal(await a.save('new','111111',{sameSession:()=>false}),false);
  assert.equal((await b.list()).new.passcode,'654321');
  const ticket = await a.stageParent('example', '312658', ()=>true);
  assert.deepEqual((await a.pendingParents()).example,'312658');
  assert.equal(JSON.stringify(data).includes('312658'),false);
  const reopened = await b.stageParent('example','987654',()=>true);
  assert.equal(reopened.pin,ticket.pin);
  const captured = await b.pendingParentCipher('example');
  assert.equal(captured.iv,ticket.cipher.iv);
  assert.equal(captured.data,ticket.cipher.data);
  await b.finishParent('example',captured,()=>true);
  assert.equal((await a.pendingParents()).example,undefined);
  const replacement = await a.stageParent('example','987654',()=>true);
  await b.finishParent('example',captured,()=>true);
  assert.equal((await a.pendingParents()).example,'987654');
  await b.finishParent('example',replacement.cipher,()=>true);
  assert.equal((await a.pendingParents()).example,undefined);
  await b.remove('new');
  await b.remove('staff1');
  assert.equal(Object.keys(await b.list()).length,0);
  console.log('Founder encrypted vault roundtrip and wrong-passphrase checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
