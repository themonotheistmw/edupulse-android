'use strict';

// Tests run only against the local Realtime Database Emulator. The demo-
// prefixed project ID cannot refer to a real Firebase project.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require('@firebase/rules-unit-testing');
const {
  equalTo,
  get,
  increment,
  orderByChild,
  query,
  ref,
  remove,
  serverTimestamp,
  set,
  update,
} = require('firebase/database');

const SCHOOL = 'schools_platform_v1/schools/ABMT-01';
let environment;

function as(uid) {
  return environment.authenticatedContext(uid).database();
}

function at(uid, suffix) {
  return ref(as(uid), `${SCHOOL}/${suffix}`);
}

test.before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-edupulse-security',
    database: {
      host: '127.0.0.1',
      port: 9000,
      rules: fs.readFileSync(path.join(__dirname, 'database.rules.json'), 'utf8'),
    },
  });
});

test.beforeEach(async () => {
  await environment.clearDatabase();
  await environment.withSecurityRulesDisabled(async (context) => {
    const database = context.database();
    await set(ref(database, 'founders/founder'), true);
    await set(ref(database, 'user_roles'), {
      principal: { role: 'admin', schoolId: 'ABMT-01' },
      teacherA: { role: 'teacher', schoolId: 'ABMT-01' },
      teacherB: { role: 'teacher', schoolId: 'ABMT-01' },
      accountant: { role: 'accountant', schoolId: 'ABMT-01' },
      parentA: { role: 'parent', schoolId: 'ABMT-01', studentId: 'stuA' },
      parentB: { role: 'parent', schoolId: 'ABMT-01', studentId: 'stuB' },
      outsideTeacher: { role: 'teacher', schoolId: 'OTHER' },
    });
    await set(ref(database, SCHOOL), {
      status: 'Active',
      students: {
        stuA: { className: '3rd', admNo: '', admNoKey: '' },
        stuB: { className: '4th', admNo: '', admNoKey: '' },
      },
      classTeachers: { '3rd': 'teacherA', '4th': 'teacherB' },
      markAssignments: { '3rd': { Math: 'teacherA' } },
      diaries: {
        existing: {
          id: 'existing',
          date: '2026-11-30',
          className: '3rd',
          subject: 'Math',
          classwork: 'Example',
          homework: 'Practice',
          postedByUid: 'teacherA',
        },
      },
    });
  });
});

test.after(async () => {
  await environment?.cleanup();
});

test('Founder-issued staff role grants school access and revocation removes it', async () => {
  const role = ref(as('founder'), 'user_roles/newTeacher');
  await assertFails(get(at('newTeacher', 'students')));
  await assertSucceeds(set(role, { role:'teacher', schoolId:'ABMT-01', loginEmail:'teacher.abmt01.newteacher@edupulse.app' }));
  await assertSucceeds(get(at('newTeacher', 'students')));
  await assertFails(set(ref(as('newTeacher'), 'user_roles/newTeacher/role'), 'admin'));
  await assertSucceeds(remove(role));
  await assertFails(get(at('newTeacher', 'students')));
});

test('staff read permissions match role-specific synchronization paths', async () => {
  await assertFails(get(at('teacherA', 'staff')));
  await assertFails(get(at('teacherA', 'payroll')));
  await assertFails(get(at('teacherA', 'studentLeaves')));
  await assertSucceeds(get(at('teacherA', 'staffCheckins')));
  await assertSucceeds(get(at('teacherA', 'libraryBooks')));
  await assertFails(get(at('accountant', 'attendance')));
  await assertFails(get(at('accountant', 'staffCheckins')));
  await assertFails(get(at('accountant', 'libraryBooks')));
  await assertFails(get(at('accountant', 'studentNotices')));
  await assertFails(get(at('accountant', 'billedMonths')));
  await assertSucceeds(get(at('accountant', 'payroll')));
  await assertSucceeds(get(at('accountant', 'payments')));
  await assertSucceeds(get(at('principal', 'studentNotices')));
});

test('Accountants cannot invoke Principal-only bulk billing or in-app student notices', async () => {
  await assertFails(set(at('accountant','billedMonths/2026-11'), { billedAt:'2026-11-30' }));
  await assertFails(update(at('accountant','students/stuA'), { monthlyFee:100 }));
  await assertFails(set(at('accountant','studentNotices/stuA/feeReminder'), {
    title:'Fee Reminder',message:'Please pay',date:'2026-11-30',
  }));
  await assertSucceeds(get(at('accountant','payments')));
});

test('Concurrent monthly billing updates charge once and preserve the immutable month marker', async () => {
  const first = update(at('principal', ''), {
    'students/stuA/feeBalance': increment(100),
    'students/stuA/feeStatus': 'Pending',
    'billedMonths/2026-11': { billedAt: '2026-11-30', billedBy: 'principal', count: 1 },
  });
  const second = update(at('principal', ''), {
    'students/stuA/feeBalance': increment(250),
    'students/stuA/feeStatus': 'Pending',
    'billedMonths/2026-11': { billedAt: '2026-11-30', billedBy: 'principal', count: 1 },
  });
  const outcomes = await Promise.allSettled([first, second]);
  assert.equal(outcomes.filter((result) => result.status === 'fulfilled').length, 1,
    'exactly one whole-school billing update should commit');
  assert.equal(outcomes.filter((result) => result.status === 'rejected').length, 1,
    'the competing transaction must be rejected atomically');
  const balance = (await get(at('principal', 'students/stuA/feeBalance'))).val();
  assert.ok(balance === 100 || balance === 250, `balance ${balance} must be charged once, never 350`);
  const billed = (await get(at('principal', 'billedMonths/2026-11'))).val();
  assert.equal(billed.count, 1);
  assert.equal(billed.billedBy, 'principal');
});

test('Retrying a previously billed month cannot add even a partial second charge', async () => {
  await assertSucceeds(update(at('principal', ''), {
    'students/stuA/feeBalance': increment(100),
    'billedMonths/2026-11': { billedAt: '2026-11-30', billedBy: 'principal', count: 1 },
  }));
  await assertFails(update(at('principal', ''), {
    'students/stuA/feeBalance': increment(100),
    'students/stuB/feeBalance': increment(200),
    'billedMonths/2026-11': { billedAt: '2026-11-30', billedBy: 'principal', count: 2 },
  }));
  assert.equal((await get(at('principal', 'students/stuA/feeBalance'))).val(), 100);
  assert.equal((await get(at('principal', 'students/stuB/feeBalance'))).val(), null);
});

test('teacher attendance is limited to their class and valid status values', async () => {
  await assertSucceeds(set(at('teacherA', 'attendance/2026-11-30 Morning/stuA'), 'P'));
  await assertFails(set(at('teacherA', 'attendance/2026-11-30 Morning/stuB'), 'A'));
  await assertFails(set(at('teacherA', 'attendance/2026-11-30 Morning/stuA'), 'Unexcused'));
  await assertFails(remove(at('teacherA', 'attendance/2026-11-30 Morning/stuA')));
  await assertFails(set(at('outsideTeacher', 'attendance/2026-11-30 Morning/stuA'), 'P'));
  await assertSucceeds(set(at('principal', 'attendance/2026-11-30 Morning/stuB'), 'A'));
});

test('teacher student history writes cannot cross classes or overwrite the entire history', async () => {
  await assertSucceeds(set(at('teacherA', 'attendanceByStudent/stuA/2026-11-30 Morning'), 'P'));
  await assertFails(set(at('teacherA', 'attendanceByStudent/stuB/2026-11-30 Morning'), 'P'));
  await assertFails(set(at('teacherA', 'attendanceByStudent/stuA'), { forged: 'P' }));
});

test('subject-assigned teachers can write one mark but cannot assign themselves or replace a term', async () => {
  await assertSucceeds(set(at('teacherA', 'marks/stuA/F1/Math'), 17));
  await assertFails(set(at('teacherA', 'marks/stuB/F1/Math'), 17));
  await assertFails(set(at('teacherA', 'marks/stuA/F1/Math'), 21));
  await assertFails(set(at('teacherA', 'marks/stuA/F1'), { Math: 20 }));
  await assertFails(set(at('teacherA', 'markAssignments/4th/Math'), 'teacherA'));
});

test('school-wide marks reads are admin-only; teachers and parents are scoped to students', async () => {
  await assertSucceeds(get(at('principal', 'marks')));
  await assertSucceeds(get(at('founder', 'marks')));
  await assertFails(get(at('teacherA', 'marks')));
  await assertSucceeds(get(at('teacherA', 'marks/stuA')));
  await assertFails(get(at('teacherA', 'marks/stuB')));
  await assertSucceeds(get(at('teacherB', 'marks/stuB')));
  await assertFails(get(at('parentA', 'marks')));
  await assertSucceeds(get(at('parentA', 'marks/stuA')));
  await assertFails(get(at('parentA', 'marks/stuB')));
});

test('a teacher can create an attributed diary entry but cannot impersonate a colleague', async () => {
  const diary = {
    id: 'new-diary',
    date: '2026-11-30',
    className: '3rd',
    subject: 'Math',
    classwork: 'Chapter 2',
    homework: 'Exercise 2',
    postedByUid: 'teacherA',
  };
  await assertSucceeds(set(at('teacherA', 'diaries/new-diary'), diary));
  await assertFails(set(at('teacherB', 'diaries/forged-diary'), { ...diary, id: 'forged-diary' }));
  await assertFails(remove(at('teacherB', 'diaries/existing')));
  await assertSucceeds(remove(at('teacherA', 'diaries/existing')));
});

test('parents only read diary queries for their student class', async () => {
  const own = query(at('parentA', 'diaries'), orderByChild('className'), equalTo('3rd'));
  const other = query(at('parentA', 'diaries'), orderByChild('className'), equalTo('4th'));
  await assertSucceeds(get(own));
  await assertFails(get(at('parentA', 'diaries')));
  await assertFails(get(other));
  await assertSucceeds(get(at('principal', 'diaries')));
});

test('accountant expenses require attribution and are append-only', async () => {
  const expense = {
    id: 'exp1',
    category: 'Supplies',
    amount: 250,
    title: 'Paper',
    date: '2026-11-30',
    createdAt: 1796000000000,
    recordedByUid: 'accountant',
  };
  await assertSucceeds(set(at('accountant', 'expenses/exp1'), expense));
  await assertFails(set(at('accountant', 'expenses/exp2'), { ...expense, id: 'exp2', recordedByUid: 'principal' }));
  await assertFails(update(at('accountant', 'expenses/exp1'), { amount: 1 }));
  await assertFails(remove(at('accountant', 'expenses/exp1')));
});

test('accountant ledger entries require attribution and are append-only', async () => {
  const entry = {
    id: 'entry1',
    kind: 'DEBIT',
    mode: 'CASH',
    amount: 120,
    category: 'Stationery',
    date: '2026-11-30',
    title: 'Pens',
    createdAt: 1796000000000,
    recordedByUid: 'accountant',
  };
  await assertSucceeds(set(at('accountant', 'ledgerEntries/entry1'), entry));
  await assertFails(set(at('accountant', 'ledgerEntries/entry2'), { ...entry, id: 'entry2', recordedByUid: 'principal' }));
  await assertFails(remove(at('accountant', 'ledgerEntries/entry1')));
});

test('admission number reservations prevent ownership collisions', async () => {
  await assertSucceeds(set(at('principal', 'admissionNumberIndex/a001'), 'stuA'));
  await assertSucceeds(update(at('principal', 'students/stuA'), { admNo: 'A-001', admNoKey: 'a001' }));
  await assertFails(set(at('principal', 'admissionNumberIndex/a001'), 'stuB'));
  await assertFails(update(at('principal', 'students/stuB'), { admNo: 'A-001', admNoKey: 'a001' }));
  await assertFails(set(at('teacherA', 'admissionNumberIndex/a002'), 'stuB'));
});

test('audit records cannot be forged or deleted', async () => {
  const log = { actorUid: 'teacherA', role: 'teacher', action: 'SAVE_ATTENDANCE', recordedAt: 1796000000000 };
  await assertSucceeds(set(at('teacherA', 'auditLogs/log1'), log));
  await assertFails(set(at('teacherA', 'auditLogs/log2'), { ...log, actorUid: 'principal' }));
  await assertFails(set(at('teacherA', 'auditLogs/log3'), { ...log, action: 'CREATE_LOGIN' }));
  await assertFails(remove(at('teacherA', 'auditLogs/log1')));
  await assertFails(set(at('parentA', 'auditLogs/log4'), log));
});

test('check-in requires a fresh server timestamp and an authenticated staff identity', async () => {
  const valid = {
    id: 'sc_2026-11-30_teacherA',
    uid: 'teacherA',
    date: '2026-11-30',
    time: '09:00',
    location: 'Demo campus',
    recordedAt: serverTimestamp(),
  };
  await assertSucceeds(set(at('teacherA', 'staffCheckins/sc_2026-11-30_teacherA'), valid));
  await assertFails(set(at('teacherA', 'staffCheckins/sc_2026-11-30_teacherA'), { ...valid, recordedAt: 1 }));
  await assertFails(set(at('teacherA', 'staffCheckins/sc_2026-11-30_teacherA'), { ...valid, recordedAt: null }));
  await assertFails(set(at('teacherB', 'staffCheckins/sc_2026-11-30_teacherA'), valid));
  await assertFails(remove(at('teacherA', 'staffCheckins/sc_2026-11-30_teacherA')));
});
