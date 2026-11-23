'use strict';
// Review a local EduPulse export. No database connection and no writes.
const fs = require('node:fs');

function reviewDuplicates(platform) {
  if (!platform || !platform.schools || typeof platform.schools !== 'object') {
    throw new Error('Expected an EduPulse platform backup with schools.');
  }
  const summary = [];
  for (const [code, school] of Object.entries(platform.schools)) {
    const students = school && school.students;
    if (!Array.isArray(students)) {
      throw new Error('Student list missing or invalid for school ' + code);
    }
    const counts = new Map();
    for (const student of students) {
      if (!student || typeof student !== 'object' || Array.isArray(student)) {
        throw new Error('Invalid student record in school ' + code);
      }
      const number = String(student.admNo ?? '').trim().toLocaleLowerCase('en-US');
      if (number) counts.set(number, (counts.get(number) || 0) + 1);
    }
    summary.push({
      school: code,
      students: students.length,
      duplicatedNumbers: [...counts.values()].filter(count => count > 1).length,
      affectedStudents: [...counts.values()].filter(count => count > 1).reduce((a,b) => a+b, 0)
    });
  }
  return summary;
}
if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node review-duplicate-admissions.cjs /path/to/export.json');
    const summary = reviewDuplicates(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
    console.log(JSON.stringify(summary, null, 2));
    console.log('Read-only review. No records have been changed.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { reviewDuplicates };
