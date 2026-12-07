# EduPulse 3.2.12 — final release verification

Both editions use version 3.2.12 (24), based on exact repair source 83ab6f25be906b05d89441229d462e002707973f. This workflow verifies and signs internal packages only; it does not authorize publication. Source runs 47855821580, 47855821420, 47855821318 and 47855821632 succeeded before packaging. The source includes canonical integer-paise initialization for newly created schools and its regression guard.

The owner reported a successful production reset on 7 December 2026: zero schools, one retained Founder authentication account, unchanged app configuration and Founder authorization. No synthetic data is to be introduced into the clean production project. Use a disposable environment for end-to-end tests.

Mandatory remaining gates: exact build and signing verification; actual production RTDB rules and account service compatibility; installation authorization and teacher financial isolation (including roster synchronization); durable recovery and offline behavior; physical-device acceptance; independent final review; privacy and Play compliance as applicable. Founder distribution is owner-only. Do not claim these are all complete from the automated source checks or package signing alone.

Known scope: drafts and receipt retry are not a complete offline-first database. Installation key possession is not hardware attestation. Server crash recovery for account deletion needs verification. Do not enable migration or roster flags without a verified backend.
