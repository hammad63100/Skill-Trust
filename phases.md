# Skill Trust — Four-Phase Delivery Plan

## Delivery strategy

Build a complete Sepolia MVP in four phases. Phase 1 delivers login; Phase 2 delivers role dashboards and institution setup; Phase 3 delivers real credential issuance; Phase 4 closes verification, sharing, revocation and release. Advanced capabilities stay in the post-MVP backlog.

Work serially through dependencies. A phase ends when its exit criteria pass, not when its screens merely exist. Estimates below assume one developer familiar with the stack; they are planning ranges, not commitments, and exclude provider procurement and independent audit work.

## Phase 1 — Foundation, login and account security

**Outcome:** a user can register, verify email, log in, recover access, link a wallet and reach an authorized workspace shell.

| Task | Work | Depends on |
| --- | --- | --- |
| P1-01 | Initialize pnpm monorepo, strict TypeScript, lint/format/build scripts, environment validation and README | None |
| P1-02 | Configure local MongoDB replica set, Redis, private storage and development mail; add health checks | P1-01 |
| P1-03 | Implement users, sessions, account state and institution-scoped membership model | P1-02 |
| P1-04 | Build registration, verification email, login, rotating refresh, logout and reset flows | P1-03 |
| P1-05 | Add rate limits, API error filter, request IDs, audit logging, CSRF/origin checks and permission guards | P1-04 |
| P1-06 | Implement expiring one-use wallet challenge, ownership verification, safe linking/unlinking and chain selection | P1-04 |
| P1-07 | Build responsive auth screens, shared form/button/input components and authenticated layout | P1-04, P1-05 |
| P1-08 | Add CI checks and tests for session rotation/reuse, replay, ownership and denied access | P1-05, P1-06, P1-07 |

**Exit gate:** verified users log in and log out; reset works; expired/replayed tokens and challenges fail; roles cannot be self-elevated; cross-user access fails; setup runs from README. Use an explicit local bootstrap process for the initial platform admin.

**Estimate:** 1–2 weeks.

## Phase 2 — Dashboards, institution setup and templates

**Status:** Complete. The [Phase 2 HTTP integration suite](apps/api/test/phase2.test.mjs) passed against local MongoDB.

**Outcome:** each role has a useful dashboard backed by API data; approved institutions can manage issuers and versioned templates.

| Task | Work | Depends on |
| --- | --- | --- |
| P2-01 | Create student, institution, employer and platform layouts; workspace switching and real empty/loading/error states | Phase 1 |
| P2-02 | Build institution application, validation, review queue, approve/reject/suspend records and audit trail | P2-01 |
| P2-03 | Implement invitations and institution-scoped issuer permissions, with chain-sync state represented explicitly | P2-02 |
| P2-04 | Add credential template editor, immutable versions, approval workflow and skill tags | P2-03 |
| P2-05 | Add student credential-list shell, employer profile and institution public directory with safe DTOs | P2-01, P2-02 |
| P2-06 | Define canonical payload/hash vectors, contract interfaces, transaction states and deployment configuration | P2-03, P2-04 |
| P2-07 | Test tenant isolation, application transitions, invitation permissions and template immutability | P2-02 through P2-06 |

**Exit gate:** applicant submits an application; admin records a review decision; institution manages issuer membership and approved template versions. Show approval/permission synchronization as pending until Phase 3 contracts confirm it. Issuance remains disabled; do not simulate a confirmed blockchain approval.

**Estimate:** 1–2 weeks.

## Phase 3 — Blockchain core and credential issuance

**Status:** Complete for the local MVP. Issuance and student delivery passed end-to-end against disposable Hardhat, MongoDB and SMTP services.

**Outcome:** an authorized issuer creates a real confirmed credential that its student can view and download.

| Task | Work | Depends on |
| --- | --- | --- |
| P3-01 | Implement IssuerRegistry, SchemaRegistry and CredentialRegistry, including revocation entry points and pause/recovery rules | P2-06 |
| P3-02 | Test authorization, duplicate IDs, template checks, suspension, role removal, revocation and historical issuance evidence | P3-01 |
| P3-03 | Add deployment scripts, chain/address/ABI manifests and event indexer with confirmation, checkpoint and replay handling | P3-02 |
| P3-04 | Wire institution approval, issuer permissions and schema registration to wallet transactions and confirmed projections | P3-03, Phase 2 |
| P3-05 | Implement draft validation, canonical salted commitment, frozen payload storage and idempotent issuance intents | P3-04 |
| P3-06 | Build issuer preview/sign/submit interface, network checks and transaction progress/recovery | P3-05 |
| P3-07 | Generate certificate PDF/QR asynchronously; add authorized student details/download and notification outbox | P3-06 |
| P3-08 | Prove end-to-end local issuance and recover from RPC failure, browser disconnect, transaction replacement and worker restart | P3-03 through P3-07 |

**Exit gate:** a confirmed authorized institution and issuer issue to an existing verified student; payload hash matches; student sees credential and PDF; duplicate/reverted/unauthorized transactions cannot produce issued state. The QR target route exists, with complete verification behavior delivered in Phase 4.

**Estimate:** 2–3 weeks.

## Phase 4 — Verification, revocation, sharing and release

**Status:** P4-01 through P4-06 verified locally. Release packaging and the synthetic demo are ready. P4-07 and hosted P4-08 are pending a configured Sepolia and hosting environment. See the [release evidence](docs/release-evidence.md).

**Outcome:** a complete publicly verifiable testnet MVP with privacy controls and recovery documentation.

| Task | Work | Depends on |
| --- | --- | --- |
| P4-01 | Implement verification evaluator and public ID/QR/URL interface; check integrity, historical authority, schema, revocation and expiry | Phase 3 |
| P4-02 | Implement expiring scoped private links, revocation of links and consented field rendering | P4-01 |
| P4-03 | Complete revocation UI, reason capture, transaction reconciliation and holder notifications | Phase 3 |
| P4-04 | Finish employer verification, own history and downloadable timestamped reports with authorized data | P4-01, P4-02 |
| P4-05 | Finish admin transaction/audit/security views; add metrics, alerts, retention configuration and operational runbooks | P4-01, P4-03 |
| P4-06 | Run accessibility, responsive, authorization, privacy, performance and critical E2E checks; resolve release blockers | P4-01 through P4-05 |
| P4-07 | Deploy and verify Sepolia contracts; configure hosted API/web/worker/storage/mail; execute smoke and backup-restore checks | P4-06 |
| P4-08 | Deliver demo accounts with synthetic data, setup/deployment/recovery documentation and final acceptance evidence | P4-07 |

**Exit gate:** every release acceptance criterion in `prd.md` passes. A revoked credential never shows VALID; private details never appear through public lookup; RPC outages produce an unavailable/retry state. Reports clearly state when the check occurred and do not imply perpetual validity. Secrets and issuer signing keys are absent from source control.

**Estimate:** 2–3 weeks. Overall planning range: 6–10 developer-weeks.

## Required release scenarios

1. Happy path: verify user → approve institution on-chain → authorize issuer → approve schema → issue → confirm → student download → QR verification.
2. Revocation: revoke → confirm → public verification and newly generated employer report show revoked.
3. Integrity: alter a frozen payload in an isolated test fixture → INVALID, with no private fields leaked.
4. Access: another student, institution or unprivileged wallet cannot read private details, issue or revoke.
5. Privacy: expired/revoked sharing link fails; public report omits recipient PII.
6. Reliability: simulate RPC outage, duplicate requests, replaced transaction, indexer restart and chain reorganization; no false success or duplicate credential results.
7. Historical trust: suspend an institution after valid issuance; old issuance evidence remains accurate, current suspension is visible and new issuance is blocked.

## Risks and mitigations

| Risk | Planned response |
| --- | --- |
| Advanced Web3 scope overwhelms MVP | Keep DID, Merkle batches and ZKP outside the four phases |
| Chain and database diverge | Confirmation-aware indexer, idempotent events, reconciliation and replay tests |
| Public-data leakage | Private storage, salted commitments, explicit response allowlists and consent tests |
| Wallet/RPC failures block demos | Local network integration environment plus Sepolia smoke checks and clear pending/error UI |
| Institutional trust misunderstood | Show issuance authorization and current institution status separately; avoid accreditation claims |
| Lost signing authority | Document institutional key rotation/recovery and test permissions before release |

## Post-MVP sequence

1. Merkle CSV issuance and individual/batch revocation semantics.
2. Employer API keys, quotas, bulk verification and signed retryable webhooks.
3. W3C Verifiable Credentials and DID interoperability with conformance tests.
4. Evidence-based skill graph distinguishing assessed, endorsed and self-reported skills.
5. Selective disclosure/ZKP research, threat modeling, specialist review and proof-system-specific tests.
6. Multisig governance, reputation and cross-chain support after a separate product/security review.

## Start of implementation

Begin with P1-01. Create `memory.md` during the first implementation session, following `Rules.md`. At each phase gate, record completed task IDs, actual validation results, remaining blockers and the next task. No implementation is marked complete by these planning documents.
