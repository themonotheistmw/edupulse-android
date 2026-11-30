'use strict';

// Offline regression checks. These assert structure and naming, not full
// Firebase rule evaluation; run Emulator tests before any live deployment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { expectedRole } = require('./staff-login-identity.cjs');

test('legacy and named administrator addresses recover only in their school', () => {
  assert.equal(expectedRole('admin.abmt01@edupulse.app', 'ABMT-01'), 'admin');
  assert.equal(expectedRole('admin.abmt01.mehraj@edupulse.app', 'ABMT-01'), 'admin');
  assert.equal(expectedRole('ADMIN.ABMT01.MEHRAJ@EDUPULSE.APP', 'ABMT-01'), 'admin');
  assert.equal(expectedRole('admin.alamdar03.mehraj@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('admin.abmt01.mehraj.extra@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('admin.abmt01.mehraj@other.example', 'ABMT-01'), null);
});

test('teacher and accountant recovery reject parents and wrong schools', () => {
  assert.equal(expectedRole('teacher.abmt01.mehraj@edupulse.app', 'ABMT-01'), 'teacher');
  assert.equal(expectedRole('accountant.abmt01.mehraj@edupulse.app', 'ABMT-01'), 'accountant');
  assert.equal(expectedRole('parent.abmt01.366@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('teacher.alamdar03.mehraj@edupulse.app', 'ABMT-01'), null);
  assert.equal(expectedRole('teacher.abmt01@edupulse.app', 'ABMT-01'), null);
});

test('audit entry schema binds author and claimed role to authentication', () => {
  const json = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase', 'database.rules.json'), 'utf8'));
  assert.equal(json.rules['.read'], false);
  assert.equal(json.rules['.write'], false);
  const audit = json.rules.schools_platform_v1.schools.$schoolId.auditLogs.$logId;
  assert.match(audit['.write'], /!data\.exists\(\)/);
  assert.match(audit['.write'], /newData\.exists\(\)/);
  assert.match(audit['.validate'], /child\('actorUid'\)\.val\(\) === auth\.uid/);
  assert.match(audit['.validate'], /child\('role'\)\.val\(\)/);
  assert.match(audit['.validate'], /child\('recordedAt'\)\.isNumber\(\)/);
});

test('staff check-in rules enforce ownership but preserve same-user updates', () => {
  const json = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase', 'database.rules.json'), 'utf8'));
  const checkin = json.rules.schools_platform_v1.schools.$schoolId.staffCheckins.$checkinId;
  assert.match(checkin['.write'], /data\.child\('uid'\)\.val\(\) === auth\.uid/);
  assert.match(checkin['.write'], /!data\.exists\(\) \|\|/);
  assert.match(checkin['.validate'], /child\('uid'\)\.val\(\) === auth\.uid/);
  assert.match(checkin['.validate'], /\$checkinId === 'sc_'/);
  assert.match(checkin['.validate'], /child\('date'\)\.isString\(\)/);
});

test('Founder login issuance preflights role authorization', () => {
  const founder = fs.readFileSync(path.join(__dirname, '..', 'founder', 'web', 'index.html'), 'utf8');
  assert.match(founder, /Founder verification failed\. No Authentication account was created/);
  assert.match(founder, /auth\.currentUser\?\.uid !== issuingUid/);
  assert.match(founder, /Enter a numeric PIN containing 6/);
  assert.match(founder, /independently verified .* as the intended/);
  assert.match(founder, /Existing Authentication account: no new role was granted/);
});

test('orphan recovery requires independent verification, credential rotation, and staged activation', () => {
  const recovery = fs.readFileSync(path.join(__dirname, 'reconcile-school-staff.cjs'), 'utf8');
  assert.match(recovery, /args\['identity-verified'\]!==email/);
  assert.match(recovery, /verification-method/);
  assert.match(recovery, /if\(existing\?\.role\)throw/);
  assert.match(recovery, /auth\.updateUser\(account\.uid,\{disabled:true,password:pin\}\)/);
  assert.match(recovery, /auth\.revokeRefreshTokens\(account\.uid\)/);
  assert.match(recovery, /COOLDOWN_MS=65\*60\*1000/);
  assert.match(recovery, /Date\.now\(\)-stage\.stagedAt<COOLDOWN_MS/);
  assert.match(recovery, /Date\.now\(\)-revokedAt<COOLDOWN_MS/);
  assert.match(recovery, /if\(!securedAccount\.disabled/);
  assert.match(recovery, /roleRef\.transaction\(current=>/);
  const stageCode = recovery.split('if(!activate){')[1].split('const stage=JSON.parse')[0];
  assert.doesNotMatch(stageCode, /db\.ref\('user_roles\/.*\)\.set\(/);
  assert.ok(recovery.indexOf('await auth.revokeRefreshTokens(account.uid)') < recovery.indexOf('roleRef.transaction(current=>'));
});

test('mock recovery never grants an orphan role before token expiry and verified activation', async () => {
  const script = fs.readFileSync(path.join(__dirname, 'reconcile-school-staff.cjs'), 'utf8');
  const email = 'teacher.abmt01.mehraj@edupulse.app';
  const uid = 'VERIFIED_STAFF_UID';
  const files = new Map();
  const fileModes = new Map();
  const roleRecords = {};
  const actions = [];
  let failRoleTransaction = false;
  let directoryMode = 0o700;
  const staff = { uid, email, disabled: false, displayName: 'Mehraj', tokensValidAfterTime: null };
  let now = Date.parse('2026-11-29T12:00:00Z');
  const fakeAuth = {
    async getUserByEmail(address) { return address === 'mehrajwani771@gmail.com' ? { uid: 'FOUNDER_UID' } : staff; },
    async getUser() { return staff; },
    async updateUser(_uid, patch) { Object.assign(staff, patch); actions.push('auth-update'); },
    async revokeRefreshTokens() { staff.tokensValidAfterTime = new Date(now).toISOString(); actions.push('revoke'); },
    async listUsers() { return { users: [], pageToken: null }; }
  };
  const fakeDb = { ref(location) {
    if (location.includes('/auditLogs')) return { push: () => ({ set: async () => {}, update: async () => {} }) };
    return {
      async get() {
        const value = location === 'founders/FOUNDER_UID' ? true
          : location === 'user_roles' ? roleRecords
          : location === `user_roles/${uid}` ? roleRecords[uid] || null
          : location === 'schools_platform_v1/schools/ABMT-01' ? { school: true } : null;
        return { val: () => value, exists: () => value != null };
      },
      async transaction(change) {
        if (failRoleTransaction) throw Error('Role transaction rejected');
        const value = change(roleRecords[uid] || null);
        if (value === undefined) return { committed: false };
        roleRecords[uid] = value;
        actions.push('role-granted');
        return { committed: true };
      }
    };
  }};
  const fakeFs = {
    mkdirSync() {},
    lstatSync(filename) {
      const directory = filename === '/private/edupulse-secure-backups';
      if (!directory && !files.has(filename)) throw Error('ENOENT');
      return { uid: 0, mode: directory ? directoryMode : fileModes.get(filename),
        isDirectory: () => directory, isFile: () => !directory, isSymbolicLink: () => false };
    },
    writeFileSync(filename, content, options) {
      if (options?.flag === 'wx' && files.has(filename)) throw Error('EEXIST');
      files.set(filename, content);
      if (options?.mode) fileModes.set(filename, options.mode);
    },
    readFileSync(filename) {
      if (!files.has(filename)) throw Error('ENOENT');
      return files.get(filename);
    }
  };
  async function run(...extra) {
    const errors = [];
    const fakeProcess = { argv: ['node', 'reconcile-school-staff.cjs',
      '--school=ABMT-01', `--email=${email}`, '--role=teacher', `--uid=${uid}`, '--apply', '--confirm=ABMT-01', ...extra],
      env: { FIREBASE_DATABASE_URL: 'https://example.invalid' }, exitCode: 0, getuid: () => 0 };
    const fakeRequire = id => {
      if (id === 'firebase-admin/app') return { initializeApp: () => ({}), deleteApp: async () => {} };
      if (id === 'firebase-admin/auth') return { getAuth: () => fakeAuth };
      if (id === 'firebase-admin/database') return { getDatabase: () => fakeDb };
      if (id === 'node:crypto') return { randomInt: () => 12345678 };
      if (id === 'node:fs') return fakeFs;
      if (id === 'node:os') return { homedir: () => '/private' };
      if (id === 'node:path') return path;
      if (id === './staff-login-identity.cjs') return { expectedRole };
      throw Error('Unexpected dependency ' + id);
    };
    class MockDate extends Date { static now() { return now; } }
    await vm.runInNewContext(script, { require: fakeRequire, process: fakeProcess, Date: MockDate,
      console: { log() {}, error: message => errors.push(message) } });
    return { exitCode: fakeProcess.exitCode, errors };
  }

  const denied = await run('--identity-verified=wrong@example.com', '--verification-method=in-person');
  assert.equal(denied.exitCode, 1);
  assert.equal(actions.length, 0);
  assert.equal(roleRecords[uid], undefined);

  const staged = await run(`--identity-verified=${email}`, '--verification-method=in-person');
  assert.equal(staged.exitCode, 0);
  assert.equal(staff.disabled, true);
  assert.equal(staff.password, '12345678');
  assert.deepEqual(actions, ['auth-update', 'revoke']);
  assert.equal(roleRecords[uid], undefined);

  const tooSoon = await run('--activate');
  assert.equal(tooSoon.exitCode, 1);
  assert.equal(roleRecords[uid], undefined);
  assert.equal(staff.disabled, true);

  directoryMode = 0o755;
  const publicDirectory = await run('--activate');
  assert.equal(publicDirectory.exitCode, 1);
  assert.match(publicDirectory.errors.join(' '), /private, owner-controlled directory/);
  assert.equal(roleRecords[uid], undefined);
  directoryMode = 0o700;

  const checkpointPath = [...files.keys()][0];
  fileModes.set(checkpointPath, 0o644);
  const publicCheckpoint = await run('--activate');
  assert.equal(publicCheckpoint.exitCode, 1);
  assert.match(publicCheckpoint.errors.join(' '), /private, owner-controlled regular file/);
  assert.equal(roleRecords[uid], undefined);
  fileModes.set(checkpointPath, 0o600);

  // Editing the private checkpoint's clock cannot shorten Firebase's real cooldown.
  const originalCheckpoint = files.get(checkpointPath);
  const forgedCheckpoint = JSON.parse(originalCheckpoint);
  forgedCheckpoint.stagedAt -= 66 * 60 * 1000;
  files.set(checkpointPath, JSON.stringify(forgedCheckpoint));
  const forgedEarly = await run('--activate');
  assert.equal(forgedEarly.exitCode, 1);
  assert.match(forgedEarly.errors.join(' '), /token revocation is too recent/);
  assert.equal(staff.disabled, true);
  assert.equal(roleRecords[uid], undefined);
  files.set(checkpointPath, originalCheckpoint);

  now += 66 * 60 * 1000;
  failRoleTransaction = true;
  const blockedActivation = await run('--activate');
  assert.equal(blockedActivation.exitCode, 1);
  assert.equal(staff.disabled, true, 'A failed role transaction must leave Authentication disabled');
  assert.equal(roleRecords[uid], undefined);
  failRoleTransaction = false;
  const activated = await run('--activate');
  assert.equal(activated.exitCode, 0, activated.errors.join(' '));
  assert.equal(staff.disabled, false);
  assert.equal(roleRecords[uid].role, 'teacher');
  assert.equal(roleRecords[uid].schoolId, 'ABMT-01');
  assert.deepEqual(actions, ['auth-update', 'revoke', 'role-granted', 'auth-update']);
  assert.equal(JSON.parse([...files.values()][0]).status, 'activated');
});
