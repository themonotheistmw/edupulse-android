const { isDeepStrictEqual } = require('node:util');
const { createInterface } = require('node:readline/promises');
const { stdin, stdout } = require('node:process');

const SCHOOL_FIELDS = new Map([
  ['1', ['admNo', 'Admission number']],
  ['2', ['parentPin', 'New parent PIN (6–12 digits)']],
  ['3', ['name', 'Student name']],
  ['4', ['className', 'Class']],
  ['5', ['guardian', 'Guardian name']],
  ['6', ['phone', 'Guardian phone']]
]);

const normalizedNumber = (value) => String(value ?? '').trim().toLowerCase();
const entriesOf = (roster) => Object.entries(roster || {}).filter(([, record]) => record && typeof record === 'object');

function updateStudent(roster, key, expected, field, value) {
  const entries = entriesOf(roster);
  const selected = entries.find(([entryKey]) => entryKey === key)?.[1];
  if (!selected || !isDeepStrictEqual(selected, expected)) {
    throw new Error('This student record changed. Reopen it before saving.');
  }
  if (![...SCHOOL_FIELDS.values()].some(([candidate]) => candidate === field)) {
    throw new Error('This field cannot be edited by this tool.');
  }
  if (!value || value.length > 120) throw new Error('Enter a value between 1 and 120 characters.');
  const availableNumber = (number) => number &&
    !entries.some(([otherKey, record]) => otherKey !== key && normalizedNumber(record.admNo) === number);
  if (field === 'admNo' && !availableNumber(normalizedNumber(value))) {
    throw new Error('That admission number is already used in this school.');
  }
  if (field === 'parentPin') {
    if (!/^\d{6,12}$/.test(value)) throw new Error('Use a PIN of 6 to 12 digits.');
    if (!selected.id || entries.filter(([, record]) => record.id === selected.id).length !== 1) {
      throw new Error('This student’s internal ID is missing or shared. Resolve it before assigning a parent PIN.');
    }
    if (!availableNumber(normalizedNumber(selected.admNo))) {
      throw new Error('Set a unique admission number for this student before assigning a parent PIN.');
    }
  }
  const next = Array.isArray(roster) ? roster.slice() : { ...roster };
  Object.defineProperty(next, key, { value: { ...selected, [field]: value }, writable: true, enumerable: true, configurable: true });
  return next;
}

async function main() {
  const { initializeApp, deleteApp } = require('firebase-admin/app');
  const { getDatabase } = require('firebase-admin/database');
  const app = initializeApp({
    projectId: 'edupulse-mw',
    databaseURL: 'https://edupulse-mw-default-rtdb.asia-southeast1.firebasedatabase.app'
  });
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    console.log('EduPulse student management');
    const code = (await rl.question('School code [ABMT-01]: ')).trim().toUpperCase() || 'ABMT-01';
    if (!/^[A-Z0-9_-]+$/.test(code)) throw new Error('Invalid school code.');
    const ref = getDatabase(app).ref('schools_platform_v1/schools/' + code + '/students');
    const query = (await rl.question('Search by student name or admission number: ')).trim().toLowerCase();
    if (!query) return;
    const roster = (await ref.get()).val();
    const found = entriesOf(roster).filter(([, student]) =>
      [student.name, student.admNo].some((value) => normalizedNumber(value).includes(query)));
    if (!found.length) {
      console.log('No matching students. Nothing changed.');
      return;
    }
    if (found.length > 20) {
      console.log('Too many matches. Run the tool again with a more specific name.');
      return;
    }
    found.forEach(([, student], index) => console.log(
      (index + 1) + '. ' + student.name + ' | ' + student.className +
      ' | Guardian: ' + (student.guardian || '—') + ' | Admission: ' + (student.admNo || '—')));
    const selectedOption = (await rl.question('Choose the student by list number (blank cancels): ')).trim();
    if (!/^[1-9]\d*$/.test(selectedOption) || !found[Number(selectedOption) - 1]) return;
    const [key, student] = found[Number(selectedOption) - 1];
    console.log([...SCHOOL_FIELDS].map(([option, [, label]]) => option + '. ' + label).join('\n'));
    const action = SCHOOL_FIELDS.get((await rl.question('Choose the field by list number (blank cancels): ')).trim());
    if (!action) return;
    const [field, label] = action;
    const value = (await rl.question(label + ': ')).trim();
    updateStudent(roster, key, student, field, value);
    const answer = await rl.question('Save this change for ' + student.name + ' (' + student.className + ')? Type YES: ');
    if (answer.trim() !== 'YES') {
      console.log('Cancelled. Nothing changed.');
      return;
    }
    let blocked;
    const result = await ref.transaction((current) => {
      if (current === null) return null;
      try {
        return updateStudent(current, key, student, field, value);
      } catch (error) {
        blocked = error;
        return undefined;
      }
    }, undefined, false);
    if (!result.committed || result.snapshot.child(key).child(field).val() !== value) {
      throw blocked || new Error('The change was not saved. Reopen the record and try again.');
    }
    console.log('Saved successfully. Run this tool again to make another change.');
  } finally {
    rl.close();
    await deleteApp(app);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Stopped:', error.message);
    process.exitCode = 1;
  });
}
module.exports = { updateStudent };
