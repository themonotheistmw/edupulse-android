// The Founder owns the school-level transaction. Replay uses the archived
// session ID, so an interrupted close cannot advance a pupil twice.
function prepareSessionClose(school, ending, next, terminalClass, decisions, classes, actor, timestamp) {
  if (!school || typeof ending!=='string' || typeof next!=='string' || !/^[A-Za-z0-9][A-Za-z0-9 _-]{0,79}$/.test(ending) || !/^[A-Za-z0-9][A-Za-z0-9 _-]{0,79}$/.test(next) || ending === next) throw Error('Enter two different valid session names.');
  if (school.archives?.[ending] || school.archives?.[next] || (school.academicSession && school.academicSession !== ending)) throw Error('The ending session is already archived or does not match the active session.');
  const roster = Object.entries(school.students || {}).filter(([, s]) => !['Left','Graduated','Transferred'].includes(s.status));
  if (!decisions || typeof decisions !== 'object' || Array.isArray(decisions) || roster.length !== Object.keys(decisions).length || roster.some(([id])=>!Object.hasOwn(decisions,id))) throw Error('The roster changed. Refresh the preview.');
  const index = classes.indexOf(terminalClass);
  if (index < 0) throw Error('Select the last class offered by this school.');
  const archivalKeys = ['students','marks','payments','attendance','attendanceByStudent','diaries','billedMonths','examConfigs','classTeachers','examDatesheet','holidays','timetable','homeworkDone','studentLeaves','staffCheckins','staffLeaves','notices','studentNotices','expenses','ledgerEntries','payroll'];
  const archive = { session: ending, nextSession: next, archivedBy: actor, archivedAt: timestamp, decisions };
  for (const key of archivalKeys) if (school[key]) archive[key] = school[key];
  const students = { ...school.students };
  for (const [id, pupil] of roster) {
    const outcome = decisions[id];
    const position = classes.indexOf(pupil.className);
    if (!['Promote','Retain','Graduate','Transfer'].includes(outcome) || (outcome === 'Promote' && (position < 0 || position >= index)) || (outcome === 'Graduate' && position !== index)) throw Error('Review the outcome for ' + pupil.name);
    if (outcome === 'Promote') students[id] = { ...pupil, className: classes[position + 1] };
    if (outcome === 'Graduate' || outcome === 'Transfer') students[id] = { ...pupil, status:'Left', leavingReason:outcome, leavingSession:ending };
  }
  const projected = school.teacherRosterEnabled === true ? {
    teacherRoster: Object.fromEntries(Object.entries(students).map(([id,pupil]) => [id,Object.fromEntries(["id","admNo","name","className","status","guardian","phone","routeId"].filter(k=>Object.hasOwn(pupil,k) && pupil[k]!=null).map(k=>[k,pupil[k]]))]))
  } : {};
  return { ...school, students, ...projected, archives:{ ...school.archives,[ending]:archive }, academicSession:next,
    terminalClass, promotionPlan:null, marks:null,attendance:null,attendanceByStudent:null,diaries:null,examDatesheet:null };
}

async function commitSessionClose(schoolRef, baseline, reviewed) {
  function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
      keys.every(key => Object.prototype.hasOwnProperty.call(b,key) && equal(a[key],b[key]));
  }
  // Keep a complete local snapshot available for Firebase's initial transaction callback.
  const watch = () => {};
  schoolRef.on('value', watch);
  try {
    await schoolRef.once('value');
    return await schoolRef.transaction(current => equal(current,baseline) ? reviewed : undefined, undefined, false);
  } finally {
    schoolRef.off('value', watch);
  }
}

function sessionFingerprintInput(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(sessionFingerprintInput).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + sessionFingerprintInput(value[k])).join(',') + '}';
}
if (typeof module !== 'undefined') module.exports = { prepareSessionClose, commitSessionClose, sessionFingerprintInput };
