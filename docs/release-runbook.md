# Skill Trust release and recovery

## Sepolia deployment

Use a funded Sepolia deployer, a platform administrator wallet, a recovery wallet and a server-side Sepolia RPC URL. Keep the deployer key in the deployment shell or secret manager. The API, worker and web app do not need signing keys. Use separate platform and recovery addresses for hosted deployments.

From the repository root, set `CHAIN_RPC_URL`, `CHAIN_DEPLOYER_KEY`, `CHAIN_PLATFORM_WALLET`, `CHAIN_RECOVERY_WALLET`, `CHAIN_CONFIRMATIONS`, and `CHAIN_DEPLOYMENT_MANIFEST` in the deployment environment. Use `packages/contracts/deployments/sepolia.json` or another unused path for the manifest. Then run:

```powershell
pnpm --filter @skill-trust/contracts deploy
pnpm --filter @skill-trust/contracts verify:deployment
```

Wait for the manifest confirmation count before running verification. The verification command compares deployed runtime bytecode with the compiled artifacts, checks the immutable registry links and checks role assignments when the wallet addresses are supplied. Record the three registry addresses, deployment blocks, verification output and deployed Git commit.

For explorer source verification, use `packages/contracts/dist/verification-input.json` as the Solidity standard JSON input. Select Solidity 0.8.30 and the fully qualified contract name from `contracts/IssuerRegistry.sol:IssuerRegistry`, `contracts/SchemaRegistry.sol:SchemaRegistry`, and `contracts/CredentialRegistry.sol:CredentialRegistry`. Constructor arguments are:

| Registry   | Arguments in order                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------ |
| Issuer     | Platform administrator wallet                                                                    |
| Schema     | Issuer registry address                                                                          |
| Credential | Issuer registry address, schema registry address, platform administrator wallet, recovery wallet |

## Hosted services

The included Compose file runs the API, one chain worker and the Next.js app. Use a private managed MongoDB deployment with encrypted storage and backups. The current MVP stores protected credential payloads and PDFs there. Use a transactional SMTP relay with TLS and a verified sender address. Store MongoDB and SMTP credentials in the host secret manager or a restricted environment file.

1. Copy `infra/release.env.example` to `.env.release`. Fill in the external MongoDB, SMTP and RPC connection settings, JWT secret and HTTPS origins. Set `CHAIN_MANIFEST_HOST_PATH` to the verified manifest's absolute path. It must be readable by the service user.
2. Run `docker compose --env-file .env.release -f infra/release.compose.yaml config --quiet` and then `docker compose --env-file .env.release -f infra/release.compose.yaml up --build -d`.
3. Terminate TLS at the host reverse proxy and route the API and web origins to loopback ports 3001 and 3000. Keep those ports private. If using `TRUST_PROXY_HOPS=1`, the single trusted proxy must overwrite forwarded client headers before passing requests to the API.
4. The web bundle reads `NEXT_PUBLIC_API_ORIGIN` at build time. Rebuild it if that origin changes. `WEB_ORIGIN` controls the API's permitted browser origin and URLs in notifications.
5. Leave exactly one active chain worker per manifest. Verify that the operational dashboard shows a current confirmed head and a recent checkpoint. Configure your host to alert on repeated readiness failures, RPC unavailability or sustained indexer lag.

## Smoke checks

Use synthetic demo records. Keep one confirmed valid credential and one separately revoked credential. Verify that a student can access only their own private PDF, a public QR lookup leaves private claims out, a revoked share fails, and a newly generated employer report shows the current status and UTC check time.

Set `RELEASE_WEB_ORIGIN` and `RELEASE_API_ORIGIN`, plus `RELEASE_VALID_CREDENTIAL_ID` and `RELEASE_REVOKED_CREDENTIAL_ID` for the two fixtures. Run `node scripts/smoke-release.mjs`. The script checks health, the share page's privacy headers, public response fields and the expected statuses. Supply both fixture IDs for the full hosted check. Record the command output with the release commit.

## Backup and restore drill

Use the managed provider's snapshots or MongoDB Database Tools. Back up the application database and the public deployment manifest together. Keep encrypted archives in restricted storage. Record the source database, snapshot time, Git commit, chain ID and manifest digest without writing connection secrets into the release notes.

```powershell
mongodump --uri $env:BACKUP_SOURCE_URI --db skill-trust --archive=skill-trust.archive --gzip
mongorestore --uri $env:RESTORE_TEST_URI --archive=skill-trust.archive --gzip --nsFrom 'skill-trust.*' --nsTo 'skill-trust-restore-drill.*'
```

Use an isolated restore instance and a fresh target database. Before recording success, compare collection counts, confirm a known credential can verify against the same registry, download its PDF as the owner, and confirm that expired consent is still denied. Do not start the delivery worker against restored data until you decide how to handle replayed notifications. Never put a restore URI with credentials in Git, command transcripts, or release evidence.

## Recovery

- If RPC is unavailable, public verification responds with an availability error. Restore the provider connection and confirm that the checkpoint resumes before declaring the incident resolved.
- If the chain reorganizes, the worker withdraws affected confirmations and replays from deployment. Wait for the confirmed head and checkpoint to converge, then verify both smoke fixtures again.
- If notification delivery fails, check the SMTP relay. Delivery retries persist in MongoDB and use a stable message ID.
- Operational request events expire after `AUDIT_RETENTION_DAYS` (default 30). Employer report snapshots are retained for 30 days. Private share records expire with the link. Institution decisions and chain intent history remain available for governance and reconciliation.
- For an application rollback, deploy the previous compatible image. Keep the same manifest and database. Contract migration requires a separate deployment and a documented verification strategy.

## Release gates still requiring a hosted environment

Record the live Sepolia addresses and explorer verification, HTTPS URLs, relay delivery, known-valid and known-revoked smoke output, backup and restore evidence, and the operator's release sign-off. Earlier account work covering refresh rotation, server-side logout and password reset is still open in the project progress log.
