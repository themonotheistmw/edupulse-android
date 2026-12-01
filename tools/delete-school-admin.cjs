// EduPulse: guarded, audited school administrator account deletion.
// Requires authenticated Cloud Shell and an approved request from Founder App.
// PREVIEW (default): FIREBASE_DATABASE_URL=... node tools/delete-school-admin.cjs REQUEST_ID
// APPLY: FIREBASE_DATABASE_URL=... node tools/delete-school-admin.cjs REQUEST_ID --apply --confirm=DELETE
'use strict';
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getAuth } = require('firebase-admin/auth');
const { randomUUID } = require('node:crypto');

const PROJECT = 'edupulse-mw';
const FOUNDER_EMAIL = 'mehrajwani771@gmail.com';
const MAX_AGE_MS = 15 * 60 * 1000;
const requestId = process.argv[2];
const apply = process.argv.includes('--apply');
if (!requestId || !/^[A-Za-z0-9_-]{8,128}$/.test(requestId)) throw new Error('Supply a valid deletion request ID.');
if (apply && !process.argv.includes('--confirm=DELETE')) throw new Error('Explicit --confirm=DELETE is required.');
if (!process.env.FIREBASE_DATABASE_URL) throw new Error('FIREBASE_DATABASE_URL is required.');

async function main() {
  const app = initializeApp({ projectId: PROJECT, databaseURL: process.env.FIREBASE_DATABASE_URL });
  try {
    const db = getDatabase(app);
    const auth = getAuth(app);
    const requestRef = db.ref(`admin_deletion_requests/${requestId}`);
    const request = (await requestRef.get()).val();
    if (!request) throw new Error('Deletion request not found.');
    if (request.status !== 'pending' && request.status !== 'processing') throw new Error(`Request is ${request.status}; cannot execute.`);
    const { founderUid, targetUid, schoolId, targetEmail, createdAt } = request;
    if (![founderUid, targetUid, schoolId, targetEmail].every(x => typeof x === 'string' && x.length > 0)) throw new Error('Malformed request.');
    if (founderUid === targetUid || targetEmail.toLowerCase() === FOUNDER_EMAIL) throw new Error('Protected Founder account cannot be deleted.');
    const founder = await auth.getUserByEmail(FOUNDER_EMAIL);
    if (founder.uid !== founderUid || (await db.ref(`founders/${founderUid}`).get()).val() !== true) throw new Error('Request did not originate from the protected Founder.');
    if (!Number.isFinite(createdAt) || Date.now() - createdAt > MAX_AGE_MS || createdAt > Date.now() + 60000) throw new Error('Request expired. Submit and verify a new request.');
    if (!(await db.ref(`schools_platform_v1/schools/${schoolId}`).get()).exists()) throw new Error('Unknown school.');
    const role = (await db.ref(`user_roles/${targetUid}`).get()).val();
    if (!role || role.role !== 'admin' || role.schoolId !== schoolId) throw new Error('Target is not a current admin of the selected school.');
    const target = await auth.getUser(targetUid);
    if ((target.email || '').toLowerCase() !== targetEmail.toLowerCase()) throw new Error('Target email changed. Request must be recreated.');
    if (await db.ref(`founders/${targetUid}`).get().then(s => s.val() === true)) throw new Error('Cannot delete another Founder.');
    const admins = (await db.ref('user_roles').get()).val() || {};
    if (!Object.entries(admins).some(([uid,r]) => uid !== targetUid && r?.schoolId === schoolId && r?.role === 'admin')) throw new Error('Cannot remove the last administrator. Appoint a replacement first.');
    console.log(JSON.stringify({requestId,schoolId,targetUid,targetEmail,role:role.role,founderVerified:true,recordsPreserved:true,action:apply?'DELETE':'PREVIEW'},null,2));
    if (!apply) { console.log('READ-ONLY PREVIEW. Nothing changed.'); return; }
    const auditRef = db.ref(`admin_deletion_audit/${requestId}`);
    const claim = await requestRef.child('status').transaction(value => value === 'pending' ? 'processing' : undefined);
    if (!claim.committed) throw new Error('Request already claimed; check the audit before retrying.');
    const started = {requestId,founderUid,targetUid,targetEmail,schoolId,roleSnapshot:role,startedAt:Date.now(),status:'processing',operationId:randomUUID()};
    // The audit must be durably saved BEFORE the irreversible Auth deletion.
    try { await auditRef.set(started); }
    catch (error) { await requestRef.child('status').set('pending'); throw error; }
    try {
      // Remove authorization before deleting Auth: previously minted ID tokens
      // can remain valid briefly even after an Authentication account is deleted.
      const roleRemoval = await db.ref(`user_roles/${targetUid}`).transaction(current => {
        if (!current || current.role !== 'admin' || current.schoolId !== schoolId ||
            JSON.stringify(current) !== JSON.stringify(role)) return;
        return null;
      }, undefined, false);
      if (!roleRemoval.committed) throw new Error('Role changed during deletion; nothing was removed.');
      await auth.revokeRefreshTokens(targetUid);
      await auth.deleteUser(targetUid);
      // Only the target account's encrypted credential is removed; the vault remains intact.
      await db.ref(`founder_credential_vault_v2/${founderUid}/entries/${targetUid}`).remove();
      const completedAt = Date.now();
      await auditRef.update({status:'completed',completedAt});
      await requestRef.update({status:'completed',completedAt});
      console.log('ADMIN LOGIN DELETED. School records preserved. Audit:',`admin_deletion_audit/${requestId}`);
    } catch(error) {
      await auditRef.update({status:'needs_review',errorCode:String(error.code || 'unknown'),failedAt:Date.now()});
      await requestRef.update({status:'needs_review'});
      throw new Error('Deletion may be partially complete. Inspect audit and reconcile manually: '+error.message);
    }
  } finally { await deleteApp(app); }
}
main().catch(error => {console.error(error.message);process.exitCode=1;});
