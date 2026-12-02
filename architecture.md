# Skill Trust — App Flow and Architecture

## Architecture

Use a TypeScript monorepo with Next.js for presentation, NestJS for business rules, MongoDB for application records, Redis/BullMQ for background work, Solidity/Hardhat for registries and private S3-compatible storage for sensitive documents. IPFS is optional for explicitly public assets only.

```mermaid
flowchart LR
  User[Student / Institution / Employer / Admin] --> Web[Next.js web]
  Web --> API[NestJS REST API]
  Web --> Wallet[EVM wallet]
  Wallet --> Chain[Registry contracts]
  API --> Mongo[(MongoDB)]
  API --> Store[Private object storage]
  API --> Queue[(Redis / BullMQ)]
  Queue --> Worker[PDF / notifications / recovery worker]
  Worker --> Store
  Worker --> Mongo
  Chain --> Indexer[Confirmation-aware event indexer]
  Indexer --> Mongo
  API --> RPC[Read-only RPC adapter]
  RPC --> Chain
```

The API owns authentication, privacy and business validation. Contracts own issuance authorization and on-chain status. MongoDB is a query projection of chain facts, not a replacement for them. The browser is never trusted to authorize an action.

## Routes and app flow

| Area | Routes | Access |
| --- | --- | --- |
| Public | `/`, `/about`, `/how-it-works`, `/institutions`, `/verify`, `/verify/[credentialId]`, `/docs`, `/contact` | Public, allowlisted fields |
| Authentication | `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` | Guest or relevant token |
| Student | `/dashboard`, `/dashboard/credentials/[id]`, `/dashboard/settings` | Student's own records |
| Institution | `/institution`, `/institution/application`, `/institution/issuers`, `/institution/templates`, `/institution/credentials`, `/institution/issue`, `/institution/settings` | Membership and permissions |
| Employer | `/employer`, `/employer/verify`, `/employer/history`, `/employer/reports`, `/employer/profile` | Employer-owned records and consent |
| Platform | `/admin/applications`, `/admin/institutions`, `/admin/credentials`, `/admin/audit`, `/admin/security` | Platform administrator |
| Private share | `/share/[token]` | Expiring scoped capability; no indexing |

After login, load memberships from the API and select the appropriate workspace. Route guards improve navigation; API guards enforce access. Pending institutions see application status and cannot issue.

## Folder and file structure

```text
skill-trust/
  prd.md
  architecture.md
  Rules.md
  phases.md
  design.md
  README.md
  .env.example
  package.json
  pnpm-workspace.yaml
  apps/
    web/
      src/app/                 # Next.js routes and layouts
      src/components/ui/       # Shared accessible primitives
      src/features/            # auth, credentials, institutions, verification
      src/lib/                 # API client, query client, wallet configuration
      src/styles/globals.css   # Design tokens and global styles
      tests/e2e/
    api/
      src/main.ts
      src/app.module.ts
      src/common/              # Guards, filters, request IDs, validation
      src/modules/             # auth, users, institutions, issuers, schemas,
                               # credentials, verification, shares, employers,
                               # transactions, audit, notifications, storage
      test/integration/
    worker/
      src/jobs/                # PDFs, notification outbox, reconciliation
      src/indexer/             # Checkpoints, log ingestion, reorg handling
      src/main.ts
  packages/
    contracts/
      contracts/IssuerRegistry.sol
      contracts/CredentialRegistry.sol
      contracts/SchemaRegistry.sol
      test/
      scripts/
      deployments/             # Chain ID, addresses, deployment block, ABIs
    shared/
      src/domain/              # Enums, API types, public DTOs
      src/credential/          # Canonical payload and hash test vectors
    backend/                   # Shared DB, queue and storage adapters for API/worker
    config/                    # Shared TypeScript, lint and formatting settings
  infra/
    compose.yaml               # Local MongoDB replica set, Redis, object storage, mail
  docs/
    api/                       # OpenAPI export and examples
    decisions/                 # Architecture decision records
    runbooks/                  # Deployment, recovery, key rotation, backups
```

The tree is a proposed implementation layout; application files are created in the delivery phases. Shared backend code must not enter browser bundles.

## Core records and indexes

| Collection | Contents and key constraints |
| --- | --- |
| users | Normalized unique email, password hash, verified state, account status |
| wallets | Chain/address, user, verification timestamp; unique linked address per chain |
| sessions / challenges | Hashed refresh/reset/verification tokens and wallet challenges; TTL indexes plus explicit expiry checks |
| institutions / memberships | Application state, public profile, wallet, institution-scoped role and permissions; unique user/institution membership |
| credentialSchemas | Institution, schema ID, immutable version and commitment, approval state; unique schema/version |
| credentials | Opaque unique ID, owner, institution, issuer, schema snapshot, canonical payload reference, salt, commitment, dates, lifecycle and chain references |
| transactions | Chain, sender, nonce, hash and replacements, purpose, confirmation state, idempotency key |
| shareLinks | Hashed random token, credential, allowed fields, expiry and revocation time |
| employerProfiles / reports | Employer identity and authorized verification snapshots with checked-at time |
| auditLogs / verificationLogs | Minimal metadata, actor/action/result, request ID and retention policy |
| outbox / indexerCheckpoints | Durable notification intentions and per-chain processing cursor |

Index owner/date, institution/status/date and credential ID. Deduplicate chain events by chain ID, transaction hash and log index; retain block hash for reorg detection. Use MongoDB transactions where multi-record writes require atomicity; local development must run a replica set.

## Credential integrity and privacy

The implementation contract for formats, registry interfaces and testnet configuration is in the [blockchain integration specification](docs/blockchain-spec.md).

1. Validate against an approved immutable schema. Normalize dates to UTC ISO strings; explicitly define optional fields and numeric representations.
2. Freeze a versioned JSON payload containing opaque ID, schema version, issuer and institution references, recipient reference, claims, dates and a random 32-byte salt.
3. Canonicalize with RFC 8785 JSON canonicalization; compute `keccak256(UTF8(canonicalPayload))`. Publish shared test vectors so API and verification agree.
4. Keep the payload and salt private. Salt reduces guessing attacks against low-entropy personal data. Do not hash mutable storage URLs or generated PDF bytes into the core payload; if a source document needs integrity, include its digest explicitly.
5. Store the commitment on-chain. Regenerated PDFs are presentations of the frozen credential and carry its verification link.
6. Public verification recomputes the commitment server-side without returning private fields. Explain that independent offline recomputation requires access to the original payload and salt, which a holder may share deliberately.

## Contract boundaries

- **IssuerRegistry:** platform-controlled institution registration/approval/suspension; institution administrators manage scoped issuer permissions. Emit all authority changes. Registration uses opaque IDs and wallets, not institution application evidence.
- **SchemaRegistry:** approved version commitments scoped to institutions. Existing issued versions remain resolvable after template changes.
- **CredentialRegistry:** issue unique IDs and commitments; store issuer, institution, schema version reference and timestamps; maintain irreversible revocation; expose read functions and events. Enforce current institution/issuer/schema authorization at issuance, retaining issuance evidence for historical verification.
- **RevocationRegistry:** the source lists a separate registry. For MVP, keep revocation inside CredentialRegistry to avoid competing status sources; extract only through a documented design decision if an external interoperability need appears.
- **BatchAnchor:** post-MVP; specify tree ordering, leaf format, domain separation and proof vectors before implementing it.

Use non-upgradeable MVP contracts and a documented migration path. Contract pause should block new issuance while preserving verification and authorized revocation. Institution suspension/removal must not prevent its authorized administrator or a tightly controlled, audited platform recovery role from revoking fraudulent credentials. Test this permission model explicitly.

## Transaction and worker flow

1. API validates a draft and produces exact contract arguments for the linked issuer wallet. Wallet signs and sends; backend never holds issuer private keys. Platform approval actions follow the same wallet model.
2. Persist an issuance intent before submission. Record the returned transaction hash; worker also reconciles matching on-chain events if the browser disconnects before reporting it.
3. Treat a mined receipt as pending until configurable chain confirmations are met. Verify chain ID, target contract, calldata/event and credential commitment before accepting a transaction.
4. Index events in block ranges from a persisted checkpoint; process idempotently. On block hash mismatch, rewind to a safe checkpoint and rebuild affected projections.
5. Handle wallet rejection, reverted transactions, dropped transactions, nonce replacements and RPC outages separately. Timeout means unresolved, not automatically failed. Reconcile before resubmitting.
6. Use a durable outbox for student notifications after confirmation. Retry PDF and email jobs without reissuing the credential.

Credential lifecycle: `DRAFT → PENDING → ISSUED → REVOKED`; a definitively reverted issuance becomes `FAILED`. Expiry is a derived view of an issued, unrevoked credential. Track pending revocation separately; do not overwrite confirmed chain status with an unconfirmed action.

Verification checks existence, confirmed commitment, canonical payload integrity, issuance-time authorization, recognized schema, revocation and expiry. Return PENDING for unresolved issuance. Return a structured availability error for an unavailable authoritative check, never VALID from a stale cache. Recheck revocation before rendering a new success result.

## API boundaries

All routes use `/api/v1`; publish OpenAPI definitions and explicit response DTOs.

- Auth: register, login, refresh, logout, verify-email, password reset, wallet challenge/verify/unlink, current session.
- Institutions: application submission/read/update; administrator review, approve/reject/suspend; issuer invitation and permission management.
- Schemas: create, list, read, version and approve. Approval needs appropriate institution authority and confirmed schema registration.
- Credentials: draft/create, filtered own/scoped list, read, issuance preparation and transaction submission, status, revocation preparation/submission, authorized download.
- Verification: public `GET /verify/:credentialId`, `POST /verify`; rate-limited, allowlisted output. Report generation requires public-only output or authorized disclosure.
- Shares: owner-only create/list/revoke; token redemption with scope and expiry checks.
- Employer: profile, own history and reports. Admin: applications, audit and security views.

Use idempotency keys on issuance intents and revocation requests; bind keys to actor, operation and payload digest. Paginate list endpoints. Reject cross-institution object references on every write.

## Technical tasks

Implement in the dependency order in `phases.md`: repository and local services → auth and memberships → dashboard shells and institution/schema management → contracts and event reconciliation → issuance/storage/PDF → verification/sharing/revocation → employer reports and release checks. Each slice includes UI states, API validation, authorization, meaningful tests and setup notes.
