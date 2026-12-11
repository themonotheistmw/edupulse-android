function createSchoolExport(code, records, exportedAt) {
  if (!code || !records || typeof records !== 'object') throw Error('School data unavailable.');
  const { sheetsSyncConfig, ...school } = records;
  return { formatVersion:1, schoolCode:code, exportedAt, school };
}

async function schoolBackupKey(phrase,salt,usage){
 if(typeof phrase!=='string'||phrase.length<12)throw Error('Backup passphrase must have at least 12 characters.');
 const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(phrase),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,[usage]);
}
function backupB64(bytes){let out='';for(let i=0;i<bytes.length;i+=8192)out+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(out);}
function backupBytes(value){return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}
async function encryptSchoolBackup(snapshot,phrase){
 const plain=new TextEncoder().encode(JSON.stringify(snapshot));
 if(plain.length>4*1024*1024)throw Error('Backup exceeds the mobile recovery limit. No partial backup was generated.');
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const key=await schoolBackupKey(phrase,salt,'encrypt');
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain);
 return {formatVersion:2,algorithm:'AES-256-GCM/PBKDF2-SHA256-600000',salt:backupB64(salt),iv:backupB64(iv),ciphertext:backupB64(new Uint8Array(data))};
}
async function decryptSchoolBackup(envelope,phrase){
 if(envelope?.formatVersion!==2||envelope.algorithm!=='AES-256-GCM/PBKDF2-SHA256-600000'||typeof envelope.ciphertext!=='string'||envelope.ciphertext.length>5600000)throw Error('Unsupported backup format.');
 try{
  const salt=backupBytes(envelope.salt),iv=backupBytes(envelope.iv);
  if(salt.length!==16||iv.length!==12)throw Error();
  const key=await schoolBackupKey(phrase,salt,'decrypt');
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,backupBytes(envelope.ciphertext));
  return JSON.parse(new TextDecoder().decode(data));
 }catch{throw Error('Wrong passphrase or damaged backup. No records were changed.');}
}
if(typeof module!=='undefined')module.exports={createSchoolExport,encryptSchoolBackup,decryptSchoolBackup};
