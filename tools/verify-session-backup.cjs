'use strict';
// Read-only validation of a private year-end backup. Never contacts Firebase.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { sessionFingerprintInput } = require('../founder/web/session-close.js');

function verifySessionBackup(filePath, expectedCode, expectedHash) {
  const info = fs.statSync(filePath);
  if (!info.isFile() || (info.mode & 0o077)) throw Error('Year-end backup must be a private regular file (0600).');
  const backup = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (backup.formatVersion !== 1 || !backup.schoolCode || !backup.school || !backup.plan?.hash ||
      !backup.plan.ending || !backup.plan.next || !backup.plan.choices) throw Error('Incomplete year-end backup.');
  if (expectedCode && backup.schoolCode !== expectedCode) throw Error('Year-end backup school code does not match.');
  const hash = createHash('sha256').update(sessionFingerprintInput(backup.school)).digest('hex');
  if (hash !== backup.plan.hash || (expectedHash && hash !== expectedHash)) throw Error('Year-end backup fingerprint does not match the reviewed school records.');
  return { schoolCode: backup.schoolCode, ending: backup.plan.ending, next: backup.plan.next, hash };
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw Error('Usage: node tools/verify-session-backup.cjs PRIVATE_BACKUP.json');
    const result = verifySessionBackup(process.argv[2]);
    console.log('Verified private year-end backup:', result.schoolCode, result.ending, 'to', result.next);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { verifySessionBackup };
