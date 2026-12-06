// Shared by the School and Founder interfaces. The rules check the old totals
// and the receipt reference against the same atomic multi-location update.
function toExactPaise(rupees) {
  if(typeof rupees!=='number'||!Number.isFinite(rupees)||rupees<0)throw Error('Invalid monetary amount.');
  const n=Math.round(rupees*100);
  if(!Number.isSafeInteger(n)||Math.abs(rupees*100-n)>0.000001)throw Error('Amount cannot be represented exactly in paise.');
  return n;
}
function studentMoneyFields(payload,existing,isNew) {
  const next={...payload};
  next.monthlyFeePaise=toExactPaise(next.monthlyFee??0);next.monthlyFee=next.monthlyFeePaise/100;
  next.transportFeePaise=toExactPaise(next.transportFee??0);next.transportFee=next.transportFeePaise/100;
  if(isNew){
    next.feeBalancePaise=toExactPaise(next.feeBalance??0);next.feeBalance=next.feeBalancePaise/100;
    next.totalPaidPaise=0;next.totalPaid=0;
  }else{
    next.feeBalancePaise=existing.feeBalancePaise;next.totalPaidPaise=existing.totalPaidPaise;
  }
  return next;
}
async function postSchoolFee(db, school, student, request, actor, day) {
  const schoolRef = db.ref('schools_platform_v1/schools/' + school);
  const studentRef = schoolRef.child('students').child(student);
  const receipts = schoolRef.child('payments').child(student);
  const reversing = request.type === 'REVERSAL';
  const canonical=(await schoolRef.child('moneySchemaVersion').get()).val()===2;
  if(!['PAYMENT','WAIVER','REVERSAL'].includes(request.type))throw Error('Unknown fee entry type.');
  const entryRef = receipts.child(request.id);
  if (!Number.isSafeInteger(request.amountPaise) || request.amountPaise <= 0) throw Error('Enter a positive amount.');
  const existing = () => entryRef.get().then(s => s.val());
  const same = row => row && row.recordedBy === actor && row.type === request.type &&
    row.amountPaise === request.amountPaise && (row.notes||'') === (request.notes||'') &&
    (row.mode||'') === (request.mode||'') && (row.category||'') === (request.category||'') &&
    (row.originalId||'') === (request.originalId||'') && (!reversing || row.receiptNo === request.receiptNo);
  // Recover a confirmed transaction before consuming another receipt number.
  const confirmed=await existing();
  if(same(confirmed))return confirmed.receiptNo;
  if(confirmed)throw Error('This receipt identity is already in use.');
  if (!request.receiptNo) {
    const current=(await studentRef.get()).val();
    if(!current)throw Error('Student record unavailable.');
    if(!reversing && (canonical?request.amountPaise>current.feeBalancePaise:request.amountPaise/100>Number(current.feeBalance||0)))throw Error('Amount exceeds the outstanding balance.');
    const count = await schoolRef.child('receiptCounter').transaction(n => (Number(n) || 100) + 1);
    if(!count.committed)throw Error('Receipt allocation was not confirmed.');
    const prefix = request.type === 'WAIVER' ? 'WVR' : school.split('-')[0];
    request.receiptNo = prefix + '-' + day.slice(0, 4) + '-' + count.snapshot.val();
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const saved = await existing();
    if (same(saved)) return saved.receiptNo;
    if (saved) throw Error('This receipt has already been processed.');
    const current = (await studentRef.get()).val();
    if (!current) throw Error('Student record unavailable.');
    const before = Number(current.feeBalance || 0);
    const paid = Number(current.totalPaid || 0);
    if (![before, paid].every(n => Number.isFinite(n) && n >= 0)) throw Error('Check the existing student fee totals.');
    const amount = request.amountPaise / 100;
    let applied = Math.min(before, amount), appliedPaise=request.amountPaise;
    if(canonical&&(!Number.isSafeInteger(current.feeBalancePaise)||current.feeBalancePaise<0||!Number.isSafeInteger(current.totalPaidPaise)||current.totalPaidPaise<0))throw Error('Review the migrated account balances.');
    if(!reversing && (canonical ? request.amountPaise>current.feeBalancePaise : amount>before))throw Error('Amount exceeds the outstanding balance.');
    if (reversing) {
      const all = (await receipts.get()).val() || {};
      const original = all[request.originalId];
      if (!original || original.type !== 'PAYMENT' || original.amountPaise !== request.amountPaise ||
          request.receiptNo !== 'REV-' + original.receiptNo) throw Error('Original payment does not match.');
      if (Object.values(all).some(r => r.type === 'REVERSAL' && r.receiptNo === request.receiptNo)) throw Error('This receipt is already reversed.');
      if (!Number.isFinite(original.balanceApplied)) throw Error('This older receipt needs a balance review before reversal.');
      applied = original.balanceApplied;
      if(canonical){appliedPaise=original.balanceAppliedPaise;if(!Number.isSafeInteger(appliedPaise)||appliedPaise<0)throw Error('Receipt needs a migration review.');}
    }
    const balancePaise=canonical?(reversing?current.feeBalancePaise+appliedPaise:current.feeBalancePaise-appliedPaise):null;
    const paidPaise=canonical?(reversing?Math.max(0,current.totalPaidPaise-request.amountPaise):request.type==='PAYMENT'?current.totalPaidPaise+request.amountPaise:current.totalPaidPaise):null;
    if(canonical&&(!Number.isSafeInteger(balancePaise)||!Number.isSafeInteger(paidPaise)||balancePaise<0||paidPaise<0))throw Error('Fee totals exceed the supported range.');
    if(canonical)applied=appliedPaise/100;
    const balance = canonical?balancePaise/100:reversing ? before + applied : before - applied;
    const total = canonical?paidPaise/100:reversing ? Math.max(0, paid - amount) : request.type === 'PAYMENT' ? paid + amount : paid;
    const payment = { ...request, recordedBy: actor, paidDate: day, recordedAt: firebase.database.ServerValue.TIMESTAMP,
      previousBalance: current.feeBalance ?? null, previousPaid: current.totalPaid ?? null,
      balanceApplied: applied, balanceAfter: balance, paidAfter: total };
    if(canonical)Object.assign(payment,{previousBalancePaise:current.feeBalancePaise,previousPaidPaise:current.totalPaidPaise,balanceAppliedPaise:appliedPaise,balanceAfterPaise:balancePaise,paidAfterPaise:paidPaise});
    const patch = { ['payments/' + student + '/' + request.id]: payment };
    const fields = { feeBalance: balance, totalPaid: total, feeStatus: balance === 0 ? 'Paid' : 'Pending', lastFeeEntry: request.id };
    if(canonical)Object.assign(fields,{feeBalancePaise:balancePaise,totalPaidPaise:paidPaise});
    if (request.type === 'PAYMENT') Object.assign(fields, { lastPaymentAmount: amount, receiptNo: request.receiptNo, paidDate: day });
    for (const [field, value] of Object.entries(fields)) patch['students/' + student + '/' + field] = value;
    try {
      await schoolRef.update(patch);
      return request.receiptNo;
    } catch (err) {
      const confirmed=await existing();
      if (same(confirmed)) return confirmed.receiptNo;
      const latest = (await studentRef.get()).val();
      if (!latest || (latest.feeBalance === current.feeBalance && latest.totalPaid === current.totalPaid)) throw err;
    }
  }
  throw Error('Another fee entry changed the balance. Retry this payment.');
}

// Persist only a scoped receipt identity and a digest, not financial notes or passwords.
// A retry after process death reuses the exact same receipt ID. No automatic cash replay.
async function feeRequest(form, db, details, scope) {
  const intent=JSON.stringify(details);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(intent))),b=>b.toString(16).padStart(2,'0')).join('');
  const key='edupulse-fee-recovery-v1:'+JSON.stringify([scope.actor,scope.school,scope.student]);
  const raw=localStorage.getItem(key);
  let pending=raw?JSON.parse(raw):null;
  if(pending&&pending.digest!==digest){
    // Different amounts are not silently treated as retries of the old cash collection.
    const saved=(await db.ref('schools_platform_v1/schools/'+scope.school+'/payments/'+scope.student+'/'+pending.id).get()).val();
    if(!saved)throw Error('A previous collection for this pupil is unconfirmed. Re-enter its original details and reconcile it before collecting again.');
    if(!window.confirm('Previous receipt '+saved.receiptNo+' was recorded. Confirm that this is a separate new collection.'))throw Error('New collection cancelled.');
    localStorage.removeItem(key);pending=null;
  }
  if(!pending){
    const current=(await db.ref('schools_platform_v1/schools/'+scope.school+'/students/'+scope.student).get()).val();
    if(!current||details.amountPaise>toExactPaise(Number(current.feeBalance||0)))throw Error('Amount exceeds the outstanding balance.');
    pending={digest,id:db.ref().push().key};
    localStorage.setItem(key,JSON.stringify(pending));
  }
  if(!/^[A-Za-z0-9_-]+$/.test(pending.id||''))throw Error('Unrecognized payment recovery record.');
  form._feeKey=key;form._feeRequest={...details,id:pending.id};
  return form._feeRequest;
}
function clearConfirmedFee(form,request) {
  // Clear only the precise attempt that received a confirmed receipt.
  try{
    const key=form._feeKey;
    if(key&&JSON.parse(localStorage.getItem(key))?.id===request.id)localStorage.removeItem(key);
  }catch{}
  form._feeKey=null;form._feeRequest=null;
}
