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

## Separately approved one-account recovery

**Do not execute the following without explicit Founder approval for the exact
email, UID, school, and intended role.** The recovery tool supports both legacy
`admin.abmt01@edupulse.app` and named
`admin.abmt01.name@edupulse.app` administrator accounts, plus named teacher
and accountant accounts.

```bash
node tools/reconcile-school-staff.cjs \
  --school=ABMT-01 \
  --email=teacher.abmt01.name@edupulse.app \
  --role=teacher \
  --uid=VERIFIED_AUTH_UID \
  --apply --confirm=ABMT-01
```

This checks that Auth email and UID match, rejects disabled accounts and
Founder accounts, rejects cross-school and role-mismatch changes, writes a
private pre-change backup, then links that one existing account to its role.
It does not change the account's password unless an **individually approved**
`--reset-pin` flag is supplied. Do not send any generated PIN into chat.

Afterwards, verify that the Founder role list shows the intended account and
that the School app can sign in using the **exact** login email. A PIN reset
and any cleanup of other orphaned Auth accounts are separate operations.

## Security rules

The pull-request rule changes bind audit-log author and role claims to the
authenticated user and bind ordinary staff check-ins to the submitting staff
UID. The check-in path retains same-user GPS updates; Founder-level access
remains available. Client-generated audit logs are still not cryptographically
tamperproof or proof that a business action actually occurred.

Before deploying security rules: run Firebase Realtime Database Emulator tests
for Founder, admin, teacher, accountant, parent, cross-school, and paused-school
cases. Merge and deploy only after separate approval and backup review.
