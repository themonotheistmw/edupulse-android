// The Founder owns the school-level transaction. Replay uses the archived
// session ID, so an interrupted close cannot advance a pupil twice.
function prepareSessionClose(school, ending, next, terminalClass, decisions, classes, actor, timestamp) {
  if (!school || !ending || !next || ending === next || /[.#$/\[\]]/.test(ending + next)) throw Error('Enter two different valid session names.');
  const academicYear = value => /^(\d{4})-(\d{2})$/.exec(value);
  const oldYear = academicYear(ending), newYear = academicYear(next);
  if (oldYear || newYear) {
    const validYear = m => m && Number(m[2]) === (Number(m[1]) + 1) % 100;
    if (!validYear(oldYear) || !validYear(newYear) || Number(newYear[1]) !== Number(oldYear[1]) + 1) {
      throw Error('Use consecutive academic sessions such as 2026-27 to 2027-28.');
    }
  }
  if (school.archives?.[ending] || (school.academicSession && school.academicSession !== ending)) throw Error('The ending session is already archived or does not match the active session.');
  if (!Array.isArray(classes) || !classes.length || classes.some(c => typeof c !== 'string' || !c.trim()) || new Set(classes).size !== classes.length) {
    throw Error('The class sequence must contain unique, non-empty classes in promotion order.');
  }
  const roster = Object.entries(school.students || {}).filter(([, s]) => !['Left','Graduated','Transferred'].includes(s.status));
  if (!roster.length || roster.length !== Object.keys(decisions).length) throw Error('The roster changed. Refresh the preview.');
  const index = classes.indexOf(terminalClass);
  if (index < 0) throw Error('Select the last class offered by this school.');
  const archivalKeys = ['students','marks','payments','attendance','attendanceByStudent','diaries','billedMonths','examConfigs','classTeachers','examDatesheet','holidays','timetable'];
  const archive = { session: ending, nextSession: next, archivedBy: actor, archivedAt: timestamp, decisions };
  for (const key of archivalKeys) if (school[key]) archive[key] = school[key];
  const students = { ...school.students };
  for (const [id, pupil] of roster) {
    const outcome = decisions[id];
    const position = classes.indexOf(pupil.className);
    if (position < 0 || position > index) throw Error('Class for ' + pupil.name + ' is outside the reviewed school class sequence.');
    if (!['Promote','Retain','Graduate','Transfer'].includes(outcome) || (outcome === 'Promote' && (position < 0 || position >= index)) || (outcome === 'Graduate' && position !== index)) throw Error('Review the outcome for ' + pupil.name);
    if (outcome === 'Promote') students[id] = { ...pupil, className: classes[position + 1] };
    if (outcome === 'Graduate' || outcome === 'Transfer') students[id] = { ...pupil, status:'Left', leavingReason:outcome, leavingSession:ending };
  }
  return { ...school, students, archives:{ ...school.archives,[ending]:archive }, academicSession:next,
    terminalClass, marks:null,attendance:null,attendanceByStudent:null,diaries:null,examDatesheet:null };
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
