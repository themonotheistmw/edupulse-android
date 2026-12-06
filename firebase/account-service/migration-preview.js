'use strict';
// Read-only planning against an exported school snapshot. No Firebase writes.
const MONEY_FIELDS=['feeBalance','totalPaid','monthlyFee','transportFee','lastPaymentAmount'];
const ROSTER_FIELDS=['id','admNo','name','className','status','guardian','phone','routeId'];
function rupeesToPaise(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw Error('invalid amount');
  const scaled=value*100, rounded=Math.round(scaled);
  if (!Number.isSafeInteger(rounded) || Math.abs(scaled-rounded)>1e-7) throw Error('amount has excess precision or exceeds safe range');
  return rounded;
}
function teacherRoster(students={}) {
  return Object.fromEntries(Object.entries(students).map(([id,s])=>{
    if (!s || typeof s!=='object') throw Error('invalid student');
    return [id,Object.fromEntries(ROSTER_FIELDS.filter(k=>Object.hasOwn(s,k)).map(k=>[k,s[k]]))];
  }));
}
function migrationPlan(school) {
  if(!school || typeof school!=='object') throw Error('Missing school snapshot');
  const errors=[], patch={}, counts={students:0,payments:0,vouchers:0,payroll:0,archives:0};
  function convert(path,source,target,key) {
    if(!Object.hasOwn(source,key)) return;
    try {
      const amount=rupeesToPaise(source[key]);
      if(Object.hasOwn(source,target) && source[target]!==amount) throw Error('existing paise value disagrees');
      if(!Object.hasOwn(source,target)) patch[path+'/'+target]=amount;
    } catch(e){ errors.push({path:path+'/'+key,reason:e.message}); }
  }
  function walk(s,prefix) {
    for(const [id,row] of Object.entries(s.students||{})) {
      counts.students++;
      for(const k of MONEY_FIELDS){
        if(!Object.hasOwn(row,k)&&k!=='lastPaymentAmount'){
          patch[prefix+'students/'+id+'/'+k]=0;
          if(Object.hasOwn(row,k+'Paise')&&row[k+'Paise']!==0)errors.push({path:prefix+'students/'+id+'/'+k,reason:'missing rupee value conflicts with existing paise'});
          else if(!Object.hasOwn(row,k+'Paise'))patch[prefix+'students/'+id+'/'+k+'Paise']=0;
        }else convert(prefix+'students/'+id,row,k+'Paise',k);
      }
    }
    for(const [id,bag] of Object.entries(s.payments||{}))for(const [key,row] of Object.entries(bag||{})){
      counts.payments++;
      if(!Number.isSafeInteger(row.amountPaise)||row.amountPaise<=0)errors.push({path:prefix+'payments/'+id+'/'+key+'/amountPaise',reason:'invalid existing receipt amount'});
      for(const k of ['previousBalance','previousPaid','balanceApplied','balanceAfter','paidAfter'])if(row[k]!=null)convert(prefix+'payments/'+id+'/'+key,row,k+'Paise',k);
    }
    for(const module of ['expenses','ledgerEntries','payroll'])for(const [id,row] of Object.entries(s[module]||{})){
      counts[module==='payroll'?'payroll':'vouchers']++;
      for(const k of module==='payroll'?['netPaid','basicSalary','deductions','bonus']:['amount'])convert(prefix+module+'/'+id,row,k+'Paise',k);
    }
    for(const [id,archive] of Object.entries(s.archives||{})){counts.archives++;walk(archive,prefix+'archives/'+id+'/');}
  }
  walk(school,'');
  return {ready:errors.length===0,counts,errors,proposedFields:Object.keys(patch).length,patch,teacherRoster:teacherRoster(school.students)};
}
if(typeof module!=='undefined')module.exports={rupeesToPaise,teacherRoster,migrationPlan};
