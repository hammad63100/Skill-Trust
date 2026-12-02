# Project Memory

Last updated: 2026-12-02

Current phase: Phase 1 — Foundation, login and account security

Completed:

- Added the pnpm workspace and lockfile, Next.js web app and NestJS API.
- Added MongoDB and Mailpit local configuration and setup instructions.
- Implemented initial registration, email verification, sign-in and current-account API and UI.
- Passed lint, the API and web production compilation, and HTTP smoke checks for all five web routes.
- Passed an auth controller smoke check with a stubbed account lookup for input validation, unverified and invalid sign-in, and authenticated profile access.

Currently working on: None.

Next action: Run registration and email delivery against live development services and implement server-side sessions with rotation and revocation.

Blockers / unresolved decisions: Docker and a running MongoDB instance are unavailable on this machine. End-to-end registration and email delivery remain unverified.
