// The Founder owns the school-level transaction. Replay uses the archived
// session ID, so an interrupted close cannot advance a pupil twice.
function prepareSessionClose(school, ending, next, terminalClass, decisions, classes, actor, timestamp) {
  if (!school || !ending || !next || ending === next || /[.#$/\[\]]/.test(ending + next)) throw Error('Enter two different valid session names.');
  if (school.archives?.[ending] || (school.academicSession && school.academicSession !== ending)) throw Error('The ending session is already archived or does not match the active session.');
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
    if (!['Promote','Retain','Graduate','Transfer'].includes(outcome) || (outcome === 'Promote' && (position < 0 || position >= index)) || (outcome === 'Graduate' && position !== index)) throw Error('Review the outcome for ' + pupil.name);
    if (outcome === 'Promote') students[id] = { ...pupil, className: classes[position + 1] };
    if (outcome === 'Graduate' || outcome === 'Transfer') students[id] = { ...pupil, status:'Left', leavingReason:outcome, leavingSession:ending };
  }
  return { ...school, students, archives:{ ...school.archives,[ending]:archive }, academicSession:next,
    terminalClass, marks:null,attendance:null,attendanceByStudent:null,diaries:null,examDatesheet:null };
}
