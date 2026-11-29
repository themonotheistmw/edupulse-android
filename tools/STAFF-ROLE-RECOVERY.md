# EduPulse staff-role recovery (supervised only)

## Why this exists

Firebase Authentication and Realtime Database `user_roles` are separate stores.
A staff email/password account can exist while its `user_roles/<uid>` record
is absent. The Founder portal lists database roles, so an orphaned Auth account
will not be shown there and cannot complete the School app's role check.

This procedure **does not create an administrator by default**. In particular,
ABMT-01 should remain without an assigned administrator until the Founder
deliberately approves an exact account and role.

## Read-only assessment

In an authenticated, private Google Cloud Shell with Firebase Admin
credentials, from this repository and with `firebase-admin` installed:

```bash
export FIREBASE_DATABASE_URL='https://edupulse-mw-default-rtdb.asia-southeast1.firebasedatabase.app'
node tools/reconcile-school-staff.cjs --school=ABMT-01
```

The default output shows only aggregate counts. To review exact emails and UIDs
privately (never paste them, passwords, or PINs into public logs):

```bash
node tools/reconcile-school-staff.cjs --school=ABMT-01 --show-details
```

Both commands are read-only. The preview checks the verified Founder,
school existence, Firebase Auth accounts, and existing role assignments.

## Separately approved one-account recovery (two stages)

**Do not execute the following without explicit Founder approval for the exact
email, UID, school, and intended role.** Before staging, independently verify the
staff member's identity in person or through a trusted, previously established
contact channel. Email and UID matching alone do not prove who controls a PIN.
The CLI `--identity-verified` argument records the operator's attestation; it
does not perform identity verification on its own. Access to Firebase Admin
credentials must remain restricted to the authorized Founder/operator.

The recovery tool supports both legacy
`admin.abmt01@edupulse.app` and named
`admin.abmt01.name@edupulse.app` administrator accounts, plus named teacher
and accountant accounts.

### Stage: secure the existing account without granting a role

```bash
node tools/reconcile-school-staff.cjs \
  --school=ABMT-01 \
  --email=teacher.abmt01.name@edupulse.app \
  --role=teacher \
  --uid=VERIFIED_AUTH_UID \
  --identity-verified=teacher.abmt01.name@edupulse.app \
  --verification-method=in-person \
  --apply --confirm=ABMT-01
```

`--verification-method=trusted-call` is allowed when an independently trusted
contact is used. The script rejects disabled, already-assigned, cross-school,
role-mismatched and Founder accounts. It then writes a private `0600` checkpoint,
**disables the account, replaces its password with a fresh eight-digit PIN, and
revokes its Firebase refresh tokens**. It does **not** grant a role yet.
Keep the one-time PIN confidential and deliver it only to the verified staff
member. Never paste generated PINs, credentials, or checkpoint contents into
chat, issues, or build logs.

### Activate: only after old ID tokens have expired

Wait **at least 65 minutes**, then on the **same private Cloud Shell** run:

```bash
node tools/reconcile-school-staff.cjs \
  --school=ABMT-01 \
  --email=teacher.abmt01.name@edupulse.app \
  --role=teacher \
  --uid=VERIFIED_AUTH_UID \
  --activate --apply --confirm=ABMT-01
```

The script verifies its checkpoint, the disabled state, token revocation,
cooldown, and unchanged school/role details. Only then does it re-enable that
account and conditionally add its missing role. Password rotation and refresh
token revocation do not immediately invalidate already-issued Firebase ID
tokens, which is why the waiting period is mandatory.

If staging or activation fails, **stop and inspect the exact Auth UID, role,
private checkpoint and audit log before retrying**. Do not recreate the account
or repeat staging with a new PIN. The checkpoint is stored privately at
`~/edupulse-secure-backups/staff-recovery-<school>-<uid>.json` and is never
committed to GitHub. Previously assigned staff accounts are deliberately
excluded from this orphaned-login recovery procedure.

After activation, verify that the Founder role list shows the intended account
and that the School app signs in with the **exact** login email and new PIN.
Any cleanup of other orphaned accounts requires a separate approval.

## Security rules

The pull-request rule changes bind audit-log author and role claims to the
authenticated user and bind ordinary staff check-ins to the submitting staff
UID. The check-in path retains same-user GPS updates; Founder-level access
remains available. Client-generated audit logs are still not cryptographically
tamperproof or proof that a business action actually occurred.

Before deploying security rules: run Firebase Realtime Database Emulator tests
for Founder, admin, teacher, accountant, parent, cross-school, and paused-school
cases. Merge and deploy only after separate approval and backup review.
