'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

function plan(school) {
  if (!school || school.code !== 'ABMT-01' || !school.students || typeof school.students !== 'object') {
    throw new Error('ABMT school or student roster not found.');
  }
  const records = Object.values(school.students).filter(x => x != null);
  if (records.some(x => typeof x !== 'object' || !x.id || typeof x.id !== 'string')) {
    throw new Error('A student has a missing or invalid ID. Stopped for review.');
  }
  const counts = new Map();
  for (const s of records) counts.set(s.id, (counts.get(s.id) || 0) + 1);
  const duplicates = new Set([...counts].filter(([, n]) => n > 1).map(([id]) => id));
  const marks = Object.keys(school.marks || {});
  if (marks.some(key => [...duplicates].some(id => key.startsWith(id + '__')))) {
    throw new Error('Marks are linked to a shared ID. Stopped for review.');
  }
  const next = structuredClone(school);
  const used = new Set(counts.keys());
  let changed = 0;
  for (const s of Object.values(next.students).filter(x => x != null)) {
    if (!duplicates.has(s.id)) continue;
    let id;
    do { id = 'stu_' + crypto.randomUUID(); } while (used.has(id));
    used.add(id); s.id = id; changed++;
  }
  return { next, changed, duplicateGroups: duplicates.size };
}

async function main() {
  const { GoogleAuth } = require('google-auth-library');
  const client = await new GoogleAuth({scopes:['https://www.googleapis.com/auth/firebase.database','https://www.googleapis.com/auth/userinfo.email']}).getClient();
  const endpoint = 'https://edupulse-mw-default-rtdb.asia-southeast1.firebasedatabase.app/schools_platform_v1/schools/ABMT-01.json';
  const response = await client.request({url:endpoint, method:'GET', headers:{'X-Firebase-ETag':'true'}});
  const original = response.data;
  const etag = response.headers.get ? response.headers.get('etag') : response.headers.etag;
  if (!etag) throw new Error('Database did not supply an ETag. Nothing changed.');
  const {next, changed, duplicateGroups} = plan(original);
  const backup = 'edupulse-before-unique-ids-' + Date.now() + '.json';
  fs.writeFileSync(backup, JSON.stringify(original, null, 2), {mode:0o600, flag:'wx'});
  console.log('Backup saved:', backup);
  console.log('Shared ID groups:', duplicateGroups, '| Students to update:', changed);
  if (!changed) { console.log('No shared IDs found. Nothing changed.'); return; }
  const verify = structuredClone(next);
  Object.values(verify.students).filter(x => x != null).forEach((s,i) => { s.id = Object.values(original.students).filter(x => x != null)[i].id; });
  if (!isDeepStrictEqual(verify, original)) throw new Error('Unexpected change in migration. Stopped.');
  try {
    await client.request({url:endpoint, method:'PUT', headers:{'If-Match':etag,'Content-Type':'application/json'}, data:next});
  } catch (e) {
    if (e.response && e.response.status === 412) throw new Error('School data changed since the backup. No migration applied; run again.');
    throw e;
  }
  console.log('Unique IDs saved for', changed, 'students. Admission numbers and other fields retained.');
  console.log('Old attendance and homework remain under the old shared IDs and are not assigned to these students.');
}
if (require.main === module) main().catch(e => { console.error('Stopped:', e.message); process.exitCode = 1; });
module.exports = {plan};
