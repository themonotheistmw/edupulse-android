window.fetch=async()=>{throw Error('offline')};
window.addEventListener('error',e=>Lab.note('ERROR '+e.lineno+' '+e.message));
window.addEventListener('unhandledrejection',e=>Lab.note('REJECTION '+String(e.reason)));
window.sim=(()=>{
 const base='schools_platform_v1/schools/FIXTURE',data={},watchers=new Map(),payments=[],diaries=[];
 const students=Object.fromEntries(Array.from({length:1500},(_,i)=>['s'+i,{className:i<50?'5th':'6th',admNo:'Q'+i,name:'Example '+i}]));
 const school={name:'Isolated School',status:'Active',students,teacherRosterEnabled:true,teacherRoster:students,
 academicSession:'2026',moneySchemaVersion:2,classTeachers:{'5th':'fixture'}};
 for(const [k,v] of Object.entries(school))data[base+'/'+k]=v;
 Object.assign(data,{'.info/connected':true,'.info/serverTimeOffset':0,'founders/fixture':true,'schools_platform_v1/schools':{FIXTURE:school},[base+'/students/s1']:students.s1});
 const snapshot=p=>({val:()=>data[p]??null,exists:()=>data[p]!=null});
 let count=0,observer;
 const auth={currentUser:null,onAuthStateChanged(cb){observer=cb;queueMicrotask(()=>cb(null));},
 async signOut(){auth.currentUser=null;await observer(null);},
 async signInWithEmailAndPassword(email){
  const role=email.split('.')[0];
  data['user_roles/fixture']={role,schoolId:'FIXTURE',displayName:'Example',...(role==='parent'?{studentId:'s1'}:{})};
  auth.currentUser={uid:'fixture',email};await observer(auth.currentUser);
 }};
 const ref=p=>({orderByChild(){return this},equalTo(){return this},once:async()=>snapshot(p),
 on(e,cb){if(!watchers.has(p))watchers.set(p,new Set());watchers.get(p).add(cb);cb(snapshot(p));return cb},
 off(e,cb){watchers.get(p)?.delete(cb)},push:()=>({key:'test'+String(++count).padStart(16,'0')}),
 child:key=>ref(p+'/'+key),async update(batch){if(p!==base)throw Error('path');payments.push(batch);for(const [k,v]of Object.entries(batch))data[p+'/'+k]=v},
 async transaction(cb){const value=cb(data[p]??null);if(!value)return {committed:false};data[p]=value;diaries.push(value);return {committed:true}}
 });
 window.firebase={apps:[],initializeApp:()=>({}),auth:()=>auth,database:()=>({ref})};firebase.database.ServerValue={TIMESTAMP:{'.sv':'timestamp'}};
 return {auth,base,data,batches:payments,diaries,emit(p,v){data[p]=v;for(const cb of [...watchers.get(p)||[]])cb(snapshot(p))}};
})();
