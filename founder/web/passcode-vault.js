// Founder-only encrypted passcode vault. No PIN or unlock phrase is stored in plaintext.
const FounderPasscodeVault = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const bytes = n => crypto.getRandomValues(new Uint8Array(n));
  const base64 = array => btoa(String.fromCharCode(...array));
  const unbase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  async function derive(phrase, salt) {
    const material = await crypto.subtle.importKey('raw', enc.encode(phrase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},material,
      {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function seal(key,value) {
    const iv=bytes(12);
    const data=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(value)));
    return {iv:base64(iv),data:base64(data)};
  }
  async function open(key,item) {
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unbase64(item.iv)},key,unbase64(item.data));
    return dec.decode(plain);
  }
  async function unlock(db,founderUid,phrase) {
    if (!phrase || phrase.length < 10) throw Error('Vault passphrase must contain at least 10 characters.');
    const root=db.ref('founder_credential_vault_v2/'+founderUid);
    const current=(await root.get()).val();
    const salt=current?.salt ? unbase64(current.salt) : bytes(16);
    const key=await derive(phrase,salt);
    if (current?.check) {
      let value;
      try { value=await open(key,current.check); }
      catch { throw Error('Wrong vault passphrase. Existing passcodes remain encrypted.'); }
      if(value!=='EduPulse Founder Vault v2') throw Error('Vault could not be verified.');
    } else {
      const check=await seal(key,'EduPulse Founder Vault v2');
      const tx=await root.transaction(v=>v === null ? {salt:base64(salt),check,entries:{}} : undefined,undefined,false);
      if(!tx.committed) throw Error('Vault setup changed. Unlock again.');
    }
    return {
      async list(snapshot) {
        const data=(snapshot || await root.child('entries').get()).val()||{};
        const result={};
        for (const [uid,item] of Object.entries(data)) {
          result[uid]={passcode:await open(key,item)};
        }
        return result;
      },
      async save(uid,passcode,{onlyIfEmpty=false,sameSession=()=>true}={}) {
        if (!/^[A-Za-z0-9_-]+$/.test(uid)) throw Error('Invalid login identity.');
        const value=await seal(key,passcode);
        if (!sameSession()) return false;
        const entry=root.child('entries/'+uid);
        if (onlyIfEmpty) {
          const result=await entry.transaction(current=>current === null && sameSession() ? value : undefined,undefined,false);
          return result.committed;
        }
        await entry.set(value);
        return true;
      },
      async remove(uid) { await root.child('entries/'+uid).remove(); }
    };
  }
  return {unlock};
})();
