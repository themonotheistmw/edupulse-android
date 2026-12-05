# PIN reset recovery

Each reset serializes work for one Firebase Auth UID. Its private database record contains an operation ID, school ID, audit key, phase and time. During preparation it also holds the original AES-GCM ciphertext for each affected Founder vault entry. PINs and bearer tokens are excluded.

| Phase | Recovery |
| --- | --- |
| `reserved` | After 60 seconds a new worker can replace an abandoned reservation. The database checks the operation when it atomically removes the saved entries, creates the audit row and marks the reset pending. A stale worker cannot commit this batch. |
| `auth_pending` | The service submits one password update. An explicit provider rejection permits rollback. A lost response keeps the target locked. |
| `auth_rejected` | An authorized request can finish restoring still-empty vault slots for active Founders. A concurrent save takes precedence. Rollback closes the audit and releases the lock. |
| `auth_committed` | A later authorized request can complete the original audit entry. The role and password stay as recorded. |
| `completed` | A 60-second cooldown runs from completion. |

A recovery request can finish an earlier operation and return HTTP 429. Submit a new reset only if one is still needed. The service deletes temporary ciphertext backups on a confirmed password change or completed rollback.

## Lost provider response

The single Auth request carries the operation ID in the Google request-reason header. If Identity Platform Data Access audit records are already available, an operator can configure `EDUPULSE_RESET_AUDIT_PRINCIPAL` for the identity that issued these requests. The service can consult existing Cloud Logging records on an authorized retry after 60 seconds. It requires one matching terminal entry in the same project, from the configured principal and method, with the exact operation reason and target UID. Success also needs the UID in the provider response. Confirmed permission or authentication refusal allows rollback.

A missing, delayed, redacted or conflicting receipt leaves the operation pending. A worker can stop between the database commit and the outbound request. A successful sign-in alone cannot prove the original request has finished. The service will not infer a result from elapsed time, a PIN supplied by an operator or the absence of a log entry. Provider evidence availability must be verified in the intended environment before relying on this recovery route. An emulator test can establish matching and state transitions, but cannot establish what a particular Google Cloud project logs.

## Older workers

The gated database rules and the account service are a paired change. A future rollout must first retire the older reset workers, including any process already handling a request, and restrict the former service identity before starting the replacement. A new active lock uses a far-future `at` value understood by timestamp-only workers. Current workers use `phaseAt` for reservation expiry and audit times.

An unphased historical lock remains held until a verified retirement covers it. The private `credential_reset_control/legacyDrainedThrough` value is the retirement time in Unix milliseconds. It is meaningful only after the old processes and outstanding requests are accounted for. Later unphased locks still require investigation. Candidate tests use disposable emulator data. Legacy records without an operation ID cannot be matched to the new provider receipts.
