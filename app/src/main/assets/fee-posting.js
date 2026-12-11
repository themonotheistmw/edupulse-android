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
  if(same(confirmed)){request.receiptNo=confirmed.receiptNo;return confirmed.receiptNo;}
  if(confirmed)throw Error('This receipt identity is already in use.');
  if(!/^[A-Za-z0-9_-]{1,120}$/.test(request.id||'')||!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('Invalid receipt identity or date.');
  const founder=(await db.ref('founders/'+actor).get()).val()===true;
  const role=founder?'founder':(await db.ref('user_roles/'+actor).get()).val()?.role;
  if(!['founder','admin','accountant'].includes(role))throw Error('Fee collection is not authorized.');
  const cancellation=schoolRef.child('feeCancellations').child(student).child(request.id);
  const counterRef=schoolRef.child('receiptCounter');
  for (let attempt = 0; attempt < 8; attempt++) {
    const saved = await existing();
    if (same(saved)){request.receiptNo=saved.receiptNo;return saved.receiptNo;}
    if (saved) throw Error('This receipt has already been processed.');
    if((await cancellation.get()).exists())throw Error('This collection was cancelled. Start a new collection only after reconciling the cash.');
    const [studentSnap,counterSnap]=await Promise.all([studentRef.get(),counterRef.get()]);
    const current=studentSnap.val(),rawCounter=counterSnap.val(),counter=rawCounter==null?100:rawCounter;
    if(!reversing&&(!Number.isSafeInteger(counter)||counter<100||counter>=Number.MAX_SAFE_INTEGER))throw Error('Receipt counter requires a review.');
    const sequence=reversing?null:counter+1;
    const receiptNo=reversing?request.receiptNo:(request.type==='WAIVER'?'WVR-':'')+school+'-'+day.slice(0,4)+'-'+sequence;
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
    const auditId=schoolRef.child('auditLogs').push().key;
    const payment = { ...request, receiptNo, auditId, recordedBy: actor, paidDate: day, recordedAt: firebase.database.ServerValue.TIMESTAMP,
      previousBalance: current.feeBalance ?? null, previousPaid: current.totalPaid ?? null,
      balanceApplied: applied, balanceAfter: balance, paidAfter: total };
    if(canonical)Object.assign(payment,{previousBalancePaise:current.feeBalancePaise,previousPaidPaise:current.totalPaidPaise,balanceAppliedPaise:appliedPaise,balanceAfterPaise:balancePaise,paidAfterPaise:paidPaise});
    if(!reversing)payment.receiptSequence=sequence;
    const patch = { ['payments/' + student + '/' + request.id]: payment,
      ['auditLogs/'+auditId]:{actorUid:actor,role,action:reversing?'REVERSE_PAYMENT':request.type==='WAIVER'?'RECORD_WAIVER':'RECORD_PAYMENT',target:student,recordedAt:firebase.database.ServerValue.TIMESTAMP,details:{paymentId:request.id,receiptNo,amountPaise:request.amountPaise}},
      ['receiptNumbers/'+receiptNo]:{studentId:student,paymentId:request.id} };
    if(!reversing){patch.receiptCounter=sequence;patch.receiptAllocation={studentId:student,paymentId:request.id,sequence};}
    const fields = { feeBalance: balance, totalPaid: total, feeStatus: balance === 0 ? 'Paid' : 'Pending', lastFeeEntry: request.id };
    if(canonical)Object.assign(fields,{feeBalancePaise:balancePaise,totalPaidPaise:paidPaise});
    if (request.type === 'PAYMENT') Object.assign(fields, { lastPaymentAmount: amount, receiptNo, paidDate: day });
    for (const [field, value] of Object.entries(fields)) patch['students/' + student + '/' + field] = value;
    try {
      await schoolRef.update(patch);
      request.receiptNo=receiptNo;
      return receiptNo;
    } catch (err) {
      const confirmed=await existing();
      if (same(confirmed)){request.receiptNo=confirmed.receiptNo;return confirmed.receiptNo;}
      if(confirmed)throw Error('This receipt identity is already in use.');
      if((await cancellation.get()).exists())throw Error('This collection has been cancelled.');
      const [latestSnap,latestCounter]=await Promise.all([studentRef.get(),counterRef.get()]);
      const latest=latestSnap.val();
      if (!latest || (latest.feeBalance === current.feeBalance && latest.totalPaid === current.totalPaid && (reversing||latestCounter.val()===rawCounter))) throw err;
    }
  }
  throw Error('Another fee entry changed the balance. Retry this payment.');
}

// The server remembers an actor's unresolved collection across devices. No raw
// financial notes or PINs are stored in the recovery record. A cancellation is
// a permanent tombstone, so a delayed original write cannot later post cash.
async function feeRequest(form, db, details, scope) {
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(details)))),b=>b.toString(16).padStart(2,'0')).join('');
  const key='edupulse-fee-recovery-v1:'+JSON.stringify([scope.actor,scope.school,scope.student]);
  const school=db.ref('schools_platform_v1/schools/'+scope.school);
  const pointer=school.child('feeRecovery').child(scope.actor).child(scope.student);
  const receipt=id=>school.child('payments').child(scope.student).child(id);
  const cancel=id=>school.child('feeCancellations').child(scope.student).child(id);
  const valid=p=>p&&/^[A-Za-z0-9_-]{1,120}$/.test(p.id||'')&&/^[a-f0-9]{64}$/.test(p.digest||'');
  let local=null;
  try{const raw=localStorage.getItem(key);if(raw)local=JSON.parse(raw);}catch{throw Error('Local payment recovery is unreadable. Contact your administrator before collecting again.');}
  if(local&&!valid(local))throw Error('Invalid local payment recovery record. Contact your administrator.');
  let server=(await pointer.get()).val();
  if(server&&!valid(server))throw Error('Invalid server payment recovery record.');
  let pending=server||local;
  if(server&&local&&server.id!==local.id){
    const old=(await receipt(local.id).get()).val(),voided=(await cancel(local.id).get()).exists();
    if(!old&&!voided)throw Error('An older local receipt needs administrator reconciliation before collecting again.');
  }
  let chosen=null;
  if(pending){
    const saved=(await receipt(pending.id).get()).val(),voided=(await cancel(pending.id).get()).exists();
    if(saved){
      if(saved.recordedBy!==scope.actor)throw Error('Receipt recovery identity mismatch.');
      if(window.confirm('Receipt '+saved.receiptNo+' is already recorded. Is this a separate new collection? Select Cancel to avoid collecting twice.'))pending=null;
      else if((server||local).digest===digest){chosen={id:(server||local).id,digest};}
      else throw Error('Previous receipt confirmed. No new collection was submitted.');
    }else if(voided){pending=null;}
    else if(pending.digest===digest){chosen={id:pending.id,digest};}
    else{
      if(!window.confirm('The previous collection is unconfirmed. Continue ONLY if no money was retained or the full amount has been returned. This permanently cancels that receipt identity.'))throw Error('Re-enter the original details to reconcile the previous collection.');
      // Migrate a pre-upgrade local-only identity before cancelling it. The
      // server rule requires the operator to own the pending recovery pointer.
      if(!server){
        const tx=await pointer.transaction(v=>v==null?{id:pending.id,digest:pending.digest,createdAt:firebase.database.ServerValue.TIMESTAMP}:undefined,undefined,false);
        if(!tx.committed||tx.snapshot.val()?.id!==pending.id)throw Error('Another device changed this collection. Review and retry.');
        server=tx.snapshot.val();
      }
      try{await cancel(pending.id).set({actorUid:scope.actor,recordedAt:firebase.database.ServerValue.TIMESTAMP,reason:'NO_CASH_RETAINED'});}
      catch(err){
        const actual=(await receipt(pending.id).get()).val();
        if(actual)throw Error('The previous receipt was recorded as '+actual.receiptNo+'. Review it before collecting again.');
        if(!(await cancel(pending.id).get()).exists())throw err;
      }
      pending=null;
    }
  }
  if(!chosen){
    const current=(await school.child('students').child(scope.student).get()).val();
    if(!current||details.amountPaise>toExactPaise(Number(current.feeBalance||0)))throw Error('Amount exceeds the outstanding balance.');
    chosen={digest,id:db.ref().push().key};
  }
  if(!server||server.id!==chosen.id){
    const record={...chosen,createdAt:firebase.database.ServerValue.TIMESTAMP};
    const tx=await pointer.transaction(v=>(v?.id||null)===(server?.id||null)?record:undefined,undefined,false);
    if(!tx.committed||tx.snapshot.val()?.id!==chosen.id)throw Error('Another device changed this collection. Review the latest receipt and retry.');
  }
  localStorage.setItem(key,JSON.stringify(chosen));
  form._feeKey=key;form._feeRequest={...details,id:chosen.id};
  return form._feeRequest;
}
function clearConfirmedFee(form,request) {
  try{
    const key=form._feeKey;
    if(key&&JSON.parse(localStorage.getItem(key))?.id===request.id)localStorage.removeItem(key);
  }catch{}
  form._feeKey=null;form._feeRequest=null;
}
