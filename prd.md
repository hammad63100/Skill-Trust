# Skill Trust — Project Requirements Document

Version: 1.0 · Status: implementation planning · Initial release: Ethereum Sepolia testnet

## What to build

Build a responsive web platform where approved institutions issue digital credentials, students manage and share them, and employers verify authenticity and revocation status. Anchor cryptographic commitments on-chain; retain private credential data in access-controlled storage.

Blockchain proves that an authorized issuer registered a particular credential commitment. It does not prove academic quality or real-world competence.

This document reorganizes the supplied Skill Trust PRD into an executable MVP. `architecture.md` defines implementation, `Rules.md` defines engineering constraints, `phases.md` defines delivery gates, and `design.md` defines the interface.

## Target users

| User | Primary need | MVP permissions |
| --- | --- | --- |
| Student / professional | Receive, download, and share credentials | Read own credentials; manage wallet and sharing |
| Institution administrator | Operate an approved institution | Manage institution, issuers, templates, issuance and revocation |
| Issuer | Issue within an institution's delegated permissions | Use approved templates; issue and revoke within granted scope |
| Employer / recruiter | Verify candidate credentials | Public verification; consented details; own reports and history |
| Platform administrator | Maintain issuer trust | Review applications; approve or suspend institutions; inspect audit records |

Institution registration creates an application, not an approved issuer. Users may hold multiple institution-scoped memberships. Public verification requires no account.

## MVP requirements and acceptance

| ID | Feature | Acceptance criteria |
| --- | --- | --- |
| AUTH-01 | Registration and login | Student, employer and institution applicants can register; email verification gates sensitive operations; password reset works |
| AUTH-02 | Secure sessions | Passwords are hashed; refresh tokens rotate; logout revokes the session; suspended accounts cannot perform protected operations |
| AUTH-03 | Wallet linking | A signed, expiring, one-use challenge proves ownership; replay and wrong-domain signatures fail; wallet linking does not grant issuer permissions |
| AUTH-04 | Authorization | Server checks role, institution membership and resource ownership; contracts independently enforce issuer and revoker permissions |
| ORG-01 | Institution onboarding | Applicant submits required organization information; administrator reviews and records an approval or rejection reason |
| ORG-02 | Issuer management | Approved institution administrators invite, authorize and remove issuers; chain synchronization is visible before issuance is enabled |
| SCHEMA-01 | Credential templates | Create and approve versioned templates; issued credentials retain immutable schema versions |
| CRED-01 | Individual issuance | Validate recipient, dates and template; freeze canonical payload; anchor commitment; mark issued only after configured confirmations |
| CRED-02 | Credential wallet | Student sees own credentials, status, issuer, dates and skills; authorized PDF download includes QR and verification URL |
| VERIFY-01 | Public verification | ID, QR and URL lead to a result checking commitment integrity, issuance authorization, schema, revocation and expiry |
| VERIFY-02 | Result and reports | Show VALID, REVOKED, EXPIRED, INVALID, NOT_FOUND or PENDING, with timestamp, network and transaction reference when available |
| SHARE-01 | Private sharing | Holder creates expiring, revocable links; link scope explicitly determines disclosed fields; public lookup does not expose private recipient details |
| REVOKE-01 | Revocation | Authorized issuer or institution administrator submits revocation; confirmed revoked credentials never return VALID |
| EMP-01 | Employer workspace | Employer manages business profile, verifies shared credentials, and generates reports from authorized data |
| ADMIN-01 | Administration | Review institutions, inspect credential transactions and audit history, suspend institutions and manage security incidents |
| OPS-01 | Persistence and recovery | MongoDB, private object storage, Redis workers, notifications and blockchain indexer survive retries without duplicate credentials |

## Product workflows

1. **Login:** register → verify email → login → choose authorized workspace → optionally prove wallet ownership.
2. **Institution:** apply → platform review → approval transaction → confirmed registration → authorize issuer → approve template.
3. **Issue:** choose template → select registered recipient → enter data → validate and preview → issuer signs transaction → monitor → confirm → notify student.
4. **Share:** student opens credential → chooses public verification or scoped private link → employer verifies → report records verification time.
5. **Revoke:** authorized user selects reason → signs transaction → system shows pending action → chain confirms → credential becomes revoked → student notified.

MVP issuance targets an existing, email-verified student account. Issuance to unregistered recipients requires a later claim and ownership-verification workflow.

## Scope boundaries

**MVP:** authentication, wallets, institution approval, issuer permissions, templates, individual issuance, PDF/QR, public verification, private links, revocation, role dashboards, employer reports, transaction tracking, audit logs and Sepolia deployment.

**After MVP:** CSV/Merkle batch issuance, DID, W3C Verifiable Credentials, machine-readable interoperable exports, skill graphs, employer API keys/webhooks, bulk verification, selective disclosure, ZKP, multisig governance, reputation and cross-chain support. MVP skill tags are descriptive evidence labels, not a competency graph.

Advanced pages must not imply that deferred features already work. Bulk issuance appears in the source's wider scope; this plan places it after the MVP, consistent with its advanced-feature classification.

**Non-goals:** LMS, token marketplace, government identity, automatic accreditation, AI-based validity decisions, public transcripts or mainnet deployment.

## Data and trust requirements

- On-chain: opaque credential ID, commitment, issuer/institution references, schema commitment/version reference, timestamps and revocation state. Wallets and commitments remain linkable public metadata; obtain informed consent.
- Off-chain: names, emails, student identifiers, credential payloads, private PDFs, consent, sensitive reasons and application evidence.
- Public results expose only an explicit field allowlist. Private details require ownership or valid scoped consent.
- Suspension prevents new issuance; previous credentials retain historical issuance authorization. Verification also shows the institution's current status separately.
- Expiry is calculated at verification time. Revocation takes precedence over expiry.
- An RPC outage or stale index cannot produce a fresh VALID result; return a retryable availability error and the last-check time where applicable.

## Quality targets

- Standard API p95 below 500 ms, excluding external storage and blockchain latency; public verification below 3 seconds under normal conditions. Establish a repeatable load profile before release and report measured results.
- MVP availability target: 99.5% monthly, measured after deployment; not a pre-release guarantee.
- Responsive layouts from 360 px through desktop; keyboard navigation, labeled forms, visible focus and WCAG AA contrast targets.
- HTTPS outside local development, validated input, rate limits, secret isolation, access-controlled storage and tested backup restoration.
- All critical paths have automated tests: authorization, replay prevention, canonical hashing, issuance, verification, revocation and recovery.

## Release acceptance

A demonstration must register and verify users, approve an institution, authorize an issuer, issue a confirmed Sepolia credential, display it to its recipient, download a PDF, verify its QR link, revoke it and show the revoked result. Unauthorized issuance/revocation must fail at API and contract layers. Transaction failures, RPC outages and indexer restart must preserve correct state. Setup, deployment, recovery instructions and measured checks accompany the release.

## Decisions to confirm during implementation

Hosting, email provider, RPC provider, storage provider, testnet confirmation count, operational key custody, retention durations and expected load remain deployment decisions. Use local adapters and environment configuration until these are selected. Mainnet requires a separate security and operational review.
