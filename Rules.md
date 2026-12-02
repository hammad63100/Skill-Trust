# Skill Trust — Engineering Rules

## What to use

| Concern | Chosen approach |
| --- | --- |
| Repository | pnpm workspaces, TypeScript strict mode, one committed lockfile |
| Frontend | Next.js App Router, React, Tailwind CSS, shadcn/ui with accessible primitives |
| Forms and server data | React Hook Form + Zod for UI forms; TanStack Query for API state |
| API | NestJS REST, OpenAPI, class-validator/class-transformer DTOs and global validation |
| Persistence | MongoDB + Mongoose; Redis + BullMQ; private S3-compatible object storage |
| Chain | Solidity, Hardhat, OpenZeppelin AccessControl/Pausable, ethers.js |
| Wallet UI | EIP-1193 injected-wallet adapter using ethers.js; add WalletConnect adapter when configured |
| Authentication | Argon2id password hashes, short-lived JWT access tokens, rotating opaque refresh tokens stored hashed |
| Integrity | RFC 8785-compatible canonicalization library; ethers keccak256; fixed test vectors |
| Documents | Server-side PDF generation and QR library behind a worker adapter |
| Tests | Jest for Nest services/contracts as supported by chosen Hardhat setup; React Testing Library and Playwright for UI and end-to-end flows |
| Logs | Structured redacted logs with request IDs and separate audit events |

At setup, choose mutually compatible supported releases, record the runtime version, pin dependencies through the lockfile and document library choices. These are architectural choices, not claims about current release versions. Do not install multiple libraries for the same concern without a specific need.

## Security and permissions

- Validate all external input in the API; browser validation provides feedback only. Reject unknown write fields and sanitize public output with explicit DTOs.
- Check identity, account state, role, institution scope and resource ownership. Never trust a client-supplied role or tenant ID.
- Wallet challenges bind nonce, address, chain ID, domain, URI, issued time and expiry using SIWE-compatible semantics. Consume atomically once. Wallet ownership does not imply institutional authority.
- Keep access tokens in memory and refresh tokens in Secure, HttpOnly, appropriately scoped SameSite cookies. Enforce origin checks and CSRF protection on cookie-authenticated state changes; configure CORS with exact allowed origins.
- Rotate refresh tokens and detect reuse; revoke the token family on replay. Reset/verification tokens are random, hashed, expiring and one-use.
- Never commit secrets, seed phrases or private keys. `.env.example` contains placeholders. Never put server secrets in `NEXT_PUBLIC_*` variables.
- Store private documents in private buckets; authorize before issuing short-lived download URLs. Restrict upload size/type, validate actual content and quarantine unsafe files before use.
- Private share tokens need high entropy, hashed storage, expiry, revocation, rate limits, no-index headers, no third-party analytics and `Referrer-Policy: no-referrer`. Redact token paths from logs.
- Keep PII, raw authentication tokens, signed challenges, private payloads and sensitive revocation details out of logs and blockchain events.

## Library and implementation constraints

- Use audited standard cryptographic primitives and OpenZeppelin components; do not invent cryptography or custom password hashing.
- Keep domain logic in services, HTTP mapping in controllers, and persistence in adapters. Avoid controllers that also perform storage, chain and notification work.
- Keep canonical credential definitions centralized; frontend and backend validation must agree, with server validation authoritative.
- Use dependency injection and storage/RPC/email adapters so local and hosted implementations share behavior.
- Prefer small feature modules and explicit types. Avoid `any`, ignored type errors and new dependencies for trivial utilities.
- Keep Solidity compiler and tool versions fixed. Do not add proxy upgrades, token economics or payable flows to MVP contracts.
- Any change to commitment format, authority rules or contract storage needs an architecture decision record and migration analysis.

## Error handling

Return a consistent API error envelope:

```json
{
  "error": {
    "code": "ISSUER_NOT_AUTHORIZED",
    "message": "Your account cannot issue credentials for this institution.",
    "requestId": "req_example",
    "details": []
  }
}
```

| HTTP | Example code | Behavior |
| --- | --- | --- |
| 400 | VALIDATION_ERROR, INVALID_SIGNATURE | Field-level feedback; no internal exception text |
| 401 | UNAUTHORIZED, SESSION_EXPIRED | Reauthenticate; refresh at most once per failed request |
| 403 | FORBIDDEN, INSTITUTION_NOT_APPROVED, ISSUER_NOT_AUTHORIZED | Explain denied action without exposing another tenant's data |
| 404 | CREDENTIAL_NOT_FOUND | Safe missing-resource response; private resource lookup must not leak existence |
| 409 | CREDENTIAL_ALREADY_REVOKED, IDEMPOTENCY_CONFLICT | Refresh current state; prevent conflicting writes |
| 429 | RATE_LIMIT_EXCEEDED | Return retry guidance and Retry-After where supported |
| 502/503 | RPC_UNAVAILABLE, STORAGE_UPLOAD_FAILED | Retryable service failure; never show success or INVALID solely due to outage |
| 500 | INTERNAL_ERROR | Safe message and request ID; redacted internal logging |

Treat a well-formed verification outcome such as REVOKED as a successful lookup response, distinct from transport errors. INVALID means evidence failed validation, not that the RPC was unreachable.

Background jobs use bounded exponential retries with jitter; exhausted jobs remain inspectable and alertable. Do not blindly retry state-changing blockchain submissions. A dropped browser session or polling timeout does not prove a transaction failed. Reconcile chain state and nonce before enabling another submission.

## What to avoid

- Public IPFS for private certificates, names or identifiers; a hard-to-guess CID is not access control.
- Sensitive data or deterministic unsalted personal-data hashes on-chain.
- Marking credentials issued before confirmation, or showing cached VALID results when current revocation cannot be checked.
- Blocking API requests on confirmation, PDF generation, batch work or notification delivery.
- LocalStorage for session tokens, unrestricted CORS, globally assigned institution privileges or UI-only authorization.
- Mutating issued payloads when a template changes; corrections require revocation and replacement with a new credential ID.
- Fake analytics, hardcoded production roles, placeholder success states and nonfunctional deferred-feature buttons.
- Swallowed exceptions, stack traces in responses, infinite retry loops and logging raw request bodies.

## Verification and completion

Test meaningful risks: unauthorized and cross-tenant access, signature replay, canonicalization, duplicate issuance, dropped/replaced transactions, reorg recovery, private data exposure, revocation and expiry. Contract tests must cover authority removal, suspension, historical authorization and pause/recovery behavior. Run applicable lint, typecheck, build and automated tests before completing each phase. Record what actually passed and unresolved failures; do not claim a security audit from automated tests.

## Project memory convention

Do not create `memory.md` during initial planning. Create it when implementation begins. Keep it short and factual:

```text
# Project Memory
Last updated:
Current phase:
Completed: [task IDs, changed files, checks actually run]
Currently working on: [task ID and exact file path(s), or None]
Next action:
Blockers / unresolved decisions:
```

Update memory after a meaningful work session; do not mark planned tasks completed or leave a file listed as active after work stops. Never record secrets or personal data.
