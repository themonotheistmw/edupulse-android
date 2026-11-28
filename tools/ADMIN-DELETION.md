# EduPulse Founder: permanent school-admin deletion

This is a **two-step** operation: the Founder creates a short-lived request in the
Founder App; a privileged operator then completes it in authenticated Cloud Shell.
**The app never has permission to delete other Firebase Auth accounts directly.**

1. App → User Roles & Access → Permanent Delete Request on an **admin** row.
2. Type `DELETE`, re-enter the *exact* administrator username, and enter the
   **Founder's own password** for fresh Firebase reauthentication.
3. Copy the generated request ID. Requests expire after **15 minutes**.
4. In authenticated Google Cloud Shell, open the checked-out repository and run:

   ```bash
   cd ~/edupulse-check
   git pull
   export GOOGLE_CLOUD_QUOTA_PROJECT=edupulse-mw
   FIREBASE_DATABASE_URL='https://edupulse-mw-default-rtdb.asia-southeast1.firebasedatabase.app' node tools/delete-school-admin.cjs REQUEST_ID
   ```

5. Inspect the **read-only preview**. Verify the school, target UID, username,
   and that a replacement administrator exists. Only then run:

   ```bash
   FIREBASE_DATABASE_URL='https://edupulse-mw-default-rtdb.asia-southeast1.firebasedatabase.app' node tools/delete-school-admin.cjs REQUEST_ID --apply --confirm=DELETE
   ```

Never paste the Founder's password or authentication tokens into chat. Never
run the command against an unknown request ID or from an untrusted checkout.

The executor verifies the protected Founder identity, target school and
account, expiration, and replacement admin. It writes a durable audit record
at `admin_deletion_audit/REQUEST_ID` before deleting the Auth login, its
`user_roles` entry and its encrypted Founder vault entry. It **does not delete**
students, attendance, grades, receipts, payments, school metadata, or history.

If any step fails after the audit is created, the request becomes
`needs_review`. Stop and reconcile it manually. **Do not rerun a failed
request blindly or create a fresh request before investigating.**

This feature requires deployment of the updated RTDB rules before requesting
deletion from the app. Do not deploy rules until reviewed and tested.
