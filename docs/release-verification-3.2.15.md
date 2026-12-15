# EduPulse School and Founder 3.2.15

**Distribution on hold · 16 December 2026 IST · version code 27**

The paired build uses the application code at [5c62d40](https://github.com/themonotheistmw/edupulse-android/commit/5c62d4091a48980cd871cc92e139cd1c1c67143b). Both apps contain the School login form fix. The form stays active during unrelated data changes and clears on an account change. This revision also checks for stale receipts before output.

## Verified results

| Check | Result |
| --- | --- |
| [Paired build](https://github.com/themonotheistmw/edupulse-android/actions/runs/49356092244) | Both original-key signatures, package IDs, assets and bundled source verified. All 54 automated tests passed. |
| [School and Founder account flow](https://github.com/themonotheistmw/edupulse-android/actions/runs/49356555919) | The administrator issued a teacher account and reset its PIN. The new PIN retained the same identity, the old PIN failed and Founder displayed the teacher. |
| [Isolated account service](https://github.com/themonotheistmw/edupulse-android/actions/runs/49360240440) | 1,500 synthetic student records passed paise conversion and recovery checks. Device enrollment, signed challenge, claims, replay rejection and revocation passed. |
| [Android 14 launch](https://github.com/themonotheistmw/edupulse-android/actions/runs/49362006803) | Installation succeeded. School startup timed out after 17.1 seconds. Founder launch was not verified. |
| [Android 16 launch](https://github.com/themonotheistmw/edupulse-android/actions/runs/49357449334) | The emulator booted and setup exited with code 255 before launch verification. |

The [Android recheck](https://github.com/themonotheistmw/edupulse-android/actions/runs/49627192092) waits for system services and collects both login screens while keeping the startup success requirement. Check its current results before any release decision. Verify authenticated Android 14, 15 and 16 operation, keyboard, GPS, printing, sharing, memory pressure and offline recovery. The Android 15 handset was unavailable for this build.

## Deployment status

The [staged backend](https://github.com/themonotheistmw/edupulse-android/commit/af69d9f7b3bcac638c457d76672bf3c83dad5c1c) contains only the account service changes. The free production Render service still runs d1f0ade. Its installation health endpoint returned 404 while QA returned 204. The production database contains a school entry and role data. Check live rules, inventory, roster synchronization and compatibility before any rollout. Preserve all records and accounts. Keep published downloads unchanged. Direct APKs target API 34. Google Play packaging and policy acceptance are separate and still open.

## SHA-256 verification

| Edition | Digest |
| --- | --- |
| School | `7b94a7b6e087c34c3131769beefb9e55373d59e8b8f3c89c7e626d63ab58d898` |
| Founder | `0a027fab0e446360135aa76eb98921ed11943468dab7f80771686ee9d5e20149` |

The signing certificate SHA-256 is `ed7ee812fe0b040304b114f915507fde6b09d8112630552dffc249fe3bd7885f`. The two packages address production. Keep them private until release approval.
