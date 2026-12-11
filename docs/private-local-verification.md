# Local private verification automation

The workflow runs only on repair/3.2.14-final, using the existing edupulse-release self-hosted runner label. It repeats automated tests against the demo-edupulse emulators, checks browser behavior, and creates debug-only School and Founder APKs using the laptop's existing Gradle 8.13, JDK 17, Android SDK and pinned vendor cache. It publishes only short-lived private workflow artifacts. No production secrets, deployments, release signing, or public releases are used by this workflow.

Prerequisites: a trusted repository-specific runner registered on a dedicated low-privilege user account with access to the local build toolchain and cache; internet access for pinned npm dependencies and setup actions; available local emulator ports. Do not expose a personal workstation runner to untrusted pull requests. The owner may choose to run the runner only when needed. The connector cannot register or start a local runner or read its administrative status.

The workflow is not a substitute for authenticated hosted QA checks, physical-device acceptance, dependency review, production compatibility, or final signing approval. The debug APKs retain production configuration; isolated phone testing requires a separate QA build/configuration.
