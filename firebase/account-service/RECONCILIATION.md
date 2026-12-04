# PIN reset reconciliation (QA candidate; do not deploy)

The service serializes each target UID through a private RTDB lock. `auth_pending` and `auth_committed` never expire automatically; `reserved` and `completed` have a 60-second cooldown. This deliberately fails closed after a crash. No PIN, Auth token or plaintext vault data is stored in locks or audit logs.

- `auth_committed`: a later authorized reset request finalizes the existing audit without another password write and returns a retry/cooldown response.
- `auth_pending`: the provider may or may not have applied the password. Do not clear the lock just because it is old; do not rerun password replacement blindly. The intended recovery needs a controlled service drain and proof of the credential outcome, or a separately reviewed administrative reconciliation procedure. This candidate does not provide automatic recovery for that ambiguous state.
- `reserved`: after 60 seconds a new request may replace the reservation. The old worker must atomically transition its own reservation to `auth_pending` before calling Auth, so a superseded worker cannot change the password.
- Before a future rollout, drain the old reset service so an old worker cannot bypass the new lock phases. Verify with disposable accounts and no real credentials.

Vault invalidation before Auth remains conservative to avoid showing stale saved PINs. A pre-write failure can still remove vault entries; this requires a further reviewed recovery design. Role creation can be retried with the original PIN, but recovery without that PIN requires a separately authorized founder workflow. Changing school status or permissions during an in-flight Admin SDK write cannot be made atomic by rechecking alone.

No production operations are authorized by this document.

Release blocker: the legacy Admin SDK worker ignores phase and bypasses database rules. A new-worker-only check cannot fence that binary. Do not allow mixed versions or rollback to the legacy worker; a separately verified infrastructure drain and credential isolation are required before deployment. Ambiguous `auth_pending` recovery remains blocked until provider outcome can be established; elapsed time alone is not evidence.
