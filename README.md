# Skill Trust

Skill Trust is a credential issuance and verification platform. The first implementation slice covers account registration, email verification, sign-in and a protected workspace preview.

Institution applicants can submit an application and track its status from the workspace. New applications enter pending review. Platform administrators can start review, approve or reject applications, and suspend approved institutions. Every transition records the reviewer, reason and timestamp. Administrative approval precedes blockchain registration.

## Administrator setup

With the database running and `.env` configured, create a dedicated administrator account from the repository root. Use an email address controlled by the intended administrator and a unique password of at least 16 characters.

```powershell
$env:SKILL_TRUST_ADMIN_EMAIL = Read-Host "Administrator email"
$env:SKILL_TRUST_ADMIN_PASSWORD = Read-Host "Administrator password" -MaskInput
try {
  pnpm --filter @skill-trust/api bootstrap:admin
} finally {
  Remove-Item Env:SKILL_TRUST_ADMIN_EMAIL, Env:SKILL_TRUST_ADMIN_PASSWORD
}
```

Sign in with that account to open the review queue. The command creates a separate privileged account and fails if the email already exists.

## Issuer invitations

After administrative approval, the institution applicant can open **Issuer management** on the dashboard, enter an issuer’s email, and choose planned issuance or revocation permissions. The recipient signs in to a verified account with that email, switches to **Issuer workspace**, and accepts within seven days. Issuers with multiple memberships can switch between institutions there. Institutions can edit permissions, cancel an invitation, or remove an issuer. Accepted memberships show blockchain authorization as pending until the chain integration is available.

## Credential templates

Approved institutions can create templates from their dashboard, choose a credential type and optional fields, and add skill tags. Save changes as a new draft version, then approve the specific version you want to use. Earlier versions retain their original definitions and approval status. An approved version displays blockchain registration as pending.

## Student and employer workspaces

Students can open **My credentials** and browse the public institution directory while credential issuance is in development. Employers can save private business information from their dashboard. The public **Institutions** page lists institutions that have passed administrative review and shows their name, type, country and website.

## Local setup

Use Node.js 24.15 or later, pnpm 10.24, MongoDB and an SMTP server. The Compose file provides MongoDB and Mailpit for local development. You can also point the configuration at existing services.

If you already have local data, keep your existing `MONGODB_URI` to continue using it. Sign in again after updating to the renamed app.

```powershell
pnpm install
Copy-Item .env.example .env
node -p "require('node:crypto').randomBytes(32).toString('hex')"
docker compose -f infra/compose.yaml up -d --wait
pnpm dev
```

Before running `pnpm dev`, replace the `JWT_SECRET` placeholder in `.env` with the generated value. Open the web app at http://localhost:3000 and register. Open Mailpit at http://localhost:8025, follow the verification link, then sign in. The API health endpoint is http://localhost:3001/api/v1/health. Run commands from the repository root.

The current workspace uses a 15-minute access token held in browser memory. Reloading the page requires a fresh sign-in. Sign-out currently clears the browser token. Refresh rotation and server-side session revocation are upcoming Phase 1 work.

## Checks

```powershell
pnpm lint
pnpm typecheck
pnpm build
pnpm --filter @skill-trust/shared test
```

The build compiles the Solidity interfaces to ABIs and builds the shared TypeScript package. The shared tests cover credential hash vectors, transaction state transitions and deployment manifest validation. See the [blockchain integration specification](docs/blockchain-spec.md) for formats and configuration.

Run the Phase 2 HTTP integration suite with a local MongoDB instance running:

```powershell
pnpm --filter @skill-trust/api test:phase2
```

The suite defaults to MongoDB on port 27017 and creates a temporary database with a unique name. Use `TEST_MONGODB_URI` to specify a different local port or replica set. The suite covers application review, concurrent decisions, issuer membership isolation and immutable template versions. It seeds verified test accounts and does not require an SMTP server.

## Implementation plan

1. Finish Phase 1 account security with refresh sessions, revocation, password recovery, permission checks and wallet linking.
2. Build role dashboards, institution onboarding, issuer permissions and templates.
3. Implement the registries, transaction reconciliation and credential issuance.
4. Complete public verification, private sharing, revocation and Sepolia release checks.

See [phases.md](phases.md) for task IDs and completion criteria and [memory.md](memory.md) for current progress.
