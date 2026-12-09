# EduPulse 3.2.14 private repair candidate

Baseline: e2112d8b2b5a67cc58133fec9b26a1d285ddeccb (3.2.13, physical-device report 53/58).
The five reported failures are promotion, session management, offline recovery, performance and small-screen layout.

## Release gates (do not publish until satisfied)
- Run `node --test academic-repair-unit.test.cjs` from the firebase directory.
- Run `academic-repair.test.cjs` against the **demo-edupulse** Database emulator with the candidate rules. Never use the live project for emulator fixtures.
- Run all existing Firebase account, finance, installation, reset, teacher roster and Founder session tests. Run browser-smoke and Android acceptance on both apps.
- Test interrupted network: explicitly saved attendance, marks and diary entries survive restart, synchronize once, reject stale sessions and conflicting changes. Unsubmitted drafts remain local; queued records are retained until confirmed or explicitly discarded. Sign-out clears local drafts by design; warn beforehand. Accounting stays online only.
- Confirm School Admin plan review, Founder approval/re-authentication, archived marks/attendance/payments, fee carry-forward and no duplicate promotion. Validate prior archived session names and empty school closure.
- Review new rules and backend session-close code. Do not deploy rules or the hosted account service until isolated tests and review pass. New 3.2.14 academic writes require the new rules; 3.2.13 remains the working production baseline.
- Check screen sizes 320/360/390/600 CSS px; test Android keyboard, landscape and both app dialogs. Compare startup and navigation on a representative low-end device with at least 1,000 mock pupils.
- Build and test private debug APKs from the exact reviewed commit; production signing and public distribution are separate explicit gates.

## Test command (run in repository firebase directory)
Install test dependencies locally: `npm install --no-audit --no-fund --no-save firebase@10.14.1 @firebase/rules-unit-testing@3.0.4`.
Then `npx --yes firebase-tools@14.27.0 emulators:exec --project demo-edupulse --only database 'node academic-repair.test.cjs'`.

No production deployment or public release is authorized by these changes.
