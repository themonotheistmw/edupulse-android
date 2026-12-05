# PIN reset recovery

Each reset serializes work for one Firebase Auth UID. Its private database record contains an operation ID, school ID, audit key, phase and time. During preparation it also holds the original AES-GCM ciphertext for each affected Founder vault entry. PINs and bearer tokens are excluded.

| Phase | Recovery |
| --- | --- |
| `reserved` | After 60 seconds a new worker can replace an abandoned reservation. The database checks the operation when it atomically removes the saved entries, creates the audit row and records a recoverable preparation. A stale worker cannot commit this batch. |
| `prepared` | An expired preparation can be reclaimed by changing its phase atomically. The original worker may submit a password only after the scoped database write is acknowledged. Database rules recheck the reset switch and current school authorization at this transition. |
| `auth_pending` | The service submits one password update. An explicit provider rejection permits rollback. A lost response keeps the target locked. |
| `auth_rejected` | An authorized request can finish restoring still-empty vault slots for active Founders. A concurrent save takes precedence. Rollback closes the audit and releases the lock. |
| `auth_committed` | A later authorized request can complete the original audit entry. The role and password stay as recorded. |
| `completed` | A 60-second cooldown runs from completion. |

A recovery request can finish an earlier operation and return HTTP 429. Submit a new reset only if one is still needed. The service deletes temporary ciphertext backups on a confirmed password change or completed rollback.

## Lost provider response

The service sends one Auth request. Its request reason contains letters, spaces and the operation ID without hyphens. Recovery also recognizes the original and base64-encoded reasons from protocol 2. The lookup requests the newest entries first, follows pagination within a bounded time and accepts one terminal record only after the search completes. If Identity Platform Data Access audit records are already available, an operator can configure `EDUPULSE_RESET_AUDIT_PRINCIPAL` for the identity that issued these requests. The service can consult existing Cloud Logging records on an authorized retry after 60 seconds. It requires one matching terminal entry in the same project, from the configured principal and method, with the exact operation reason and target UID. Success also needs the UID in the provider response. Confirmed permission or authentication refusal allows rollback.

A missing, delayed, redacted or conflicting receipt leaves the operation pending. If the dispatch claim is unacknowledged, the worker does not send a password. It records the refusal using the operation ID without depending on a separate read. A worker that dies before it can confirm that refusal, or loses its connection to both databases, can leave an indeterminate operation. A correlated terminal record can settle that operation. A Founder can finish the audit in its original school if the account has since moved. A successful sign-in alone cannot prove the original request has finished. The service will not infer a result from elapsed time, a PIN supplied by an operator or the absence of a log entry. Provider evidence availability must be verified in the intended environment before relying on this recovery route. Verify log access with the actual recovery worker credential, not an operator's separate account. Reading Data Access logs requires `logging.logEntries.list` and `logging.privateLogEntries.list` (and access to the relevant log scope); `EDUPULSE_RESET_AUDIT_PRINCIPAL` filters the issuing identity but grants no read permission. If access is absent, keep the operation pending; do not enable paid logging or grant production IAM permissions as part of candidate testing. An emulator test can establish matching and state transitions, but cannot establish what a particular Google Cloud project logs.

## Older workers

The gated database rules and the account service are a paired change. A future rollout must first retire the older reset workers, including any process already handling a request, and restrict the former service identity before starting the replacement. A new active lock uses a far-future `at` value understood by timestamp-only workers. Current workers use `phaseAt` for reservation expiry and audit times.

An unphased historical lock remains held until a verified retirement covers it. The private `credential_reset_control/legacyDrainedThrough` value is the retirement time in Unix milliseconds. It is meaningful only after the old processes and outstanding requests are accounted for. Later unphased locks still require investigation. Candidate tests use disposable emulator data. Legacy records without an operation ID cannot be matched to the new provider receipts.

Founder slip previews and exports verify the selected saved PINs against Auth, bracketed by reads of the server-owned reset versions for that school. A later password change invalidates a previously printed slip. Retain a compatible recovery worker through rollback until all prepared, pending and terminal cleanup records are settled.
