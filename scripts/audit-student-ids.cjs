const fs = require('node:fs');

function auditStudentIds(data) {
  if (!data?.schools || typeof data.schools !== 'object' || Array.isArray(data.schools)) {
    throw new Error('Expected a platform backup with a schools object.');
  }
  return Object.entries(data.schools).map(([code, school]) => {
    const students = Object.values(school.students || {}).filter(Boolean);
    const ids = new Map();
    let missingIds = 0;
    for (const student of students) {
      if (typeof student.id !== 'string' || !student.id.trim()) {
        missingIds++;
        continue;
      }
      ids.set(student.id, (ids.get(student.id) || 0) + 1);
    }

    const sharedIds = [...ids.keys()].filter((id) => ids.get(id) > 1);
    const marksKeys = Object.keys(school.marks || {});
    const homeworkKeys = Object.keys(school.homeworkDone || {});
    const attendanceDays = Object.values(school.attendance || {}).filter(Boolean);
    return {
      school: code,
      students: students.length,
      missingIds,
      sharedIds: sharedIds.length,
      studentsWithSharedIds: sharedIds.reduce((total, id) => total + ids.get(id), 0),
      sharedIdsWithAttendance: sharedIds.filter((id) => attendanceDays.some((day) => Object.hasOwn(day, id))).length,
      sharedIdsWithMarks: sharedIds.filter((id) => marksKeys.some((key) => key.startsWith(`${id}__`))).length,
      sharedIdsWithHomework: sharedIds.filter((id) => homeworkKeys.some((key) => key.startsWith(`${id}__`))).length
    };
  });
}

if (require.main === module) {
  try {
    const file = process.argv[2];
    if (!file) throw new Error('Usage: node scripts/audit-student-ids.cjs /path/to/private-backup.json');
    console.log(JSON.stringify(auditStudentIds(JSON.parse(fs.readFileSync(file, 'utf8'))), null, 2));
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'The backup is not valid JSON.' : error.message);
    process.exitCode = 1;
  }
}
module.exports = { auditStudentIds };
