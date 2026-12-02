# Project Memory

Last updated: 2026-12-02

Current phase: Phase 2 complete. Phase 3 is next. Phase 1 account security work remains open.

Publishing workflow: Use descriptive commit messages and push completed, verified tasks to the project's GitHub repository.

Completed:

- Added the pnpm workspace and lockfile, Next.js web app and NestJS API.
- Added MongoDB and Mailpit local configuration and setup instructions.
- Implemented initial registration, email verification, sign-in and current-account API and UI.
- Passed lint, the API and web production compilation, and HTTP smoke checks for all five web routes.
- Passed an auth controller smoke check with a stubbed account lookup for input validation, unverified and invalid sign-in, and authenticated profile access.
- Pushed the Phase 1 baseline to GitHub main in commit `78368b2`.
- Completed P2-01 role workspaces and switching between the account workspace and issuer workspace. Issuers with multiple memberships can focus on one institution.
- Passed the API compile, web production build and lint. An HTTP smoke check using stubbed MongoDB model calls covered authentication, role restrictions, private summaries, input validation, ownership and duplicate submissions.
- Implemented the P2-02 administrator review queue, dedicated account bootstrap, applicant decision feedback and an atomic audit history for each status change.
- Passed API compilation, web build and lint. Review HTTP smoke checks with stubbed MongoDB operations covered authorization, allowed transitions, conflicting decisions and applicant visibility.
- Renamed the project to Skill Trust across the web app, API, workspace packages, default configuration and documentation.
- Implemented P2-03 issuer invitations, verified-account acceptance, institution-scoped permission updates and removal, and explicit pending blockchain authorization. API compilation, the web build, lint and HTTP smoke checks with stubbed MongoDB queries passed.
- Implemented P2-04 credential templates with immutable definitions, skill tags, version history and approval per version. API compilation, the web build, lint and HTTP smoke checks with stubbed MongoDB queries passed.
- Implemented P2-05 student credential-list empty state, private employer profiles and the public institution directory. API compilation, the web build, lint and HTTP smoke checks with stubbed MongoDB queries passed.
- Implemented P2-06 credential payload validation and canonical hashing, independently generated hash vectors, registry interfaces, transaction state transitions and deployment manifest validation. Shared package tests, Solidity ABI compilation and lint passed.
- Completed P2-07. All four HTTP integration tests passed against disposable local MongoDB, covering application transitions, concurrent decisions, institution isolation, issuer memberships, template versions, employer profiles and directory privacy.

Currently working on: None.

Next action: Begin P3-01 implementing the registry contracts and their authorization, pause and revocation rules. Wallet linking, refresh rotation, server-side logout and password recovery remain open from Phase 1.

Blockers / unresolved decisions: Registration email delivery and the administrator bootstrap command still need a live check. Chain authorization and issuance are Phase 3 work.
