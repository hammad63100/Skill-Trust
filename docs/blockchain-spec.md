# Blockchain integration specification

This specification defines the wire formats for Phase 3. Registry interfaces and implementations live in the contracts package. The shared package validates the credential payload and deployment manifest and provides transaction state names.

## Credential payload version 1

Use the literal format `skill-trust:credential:v1`. Credential, institution, issuer, recipient and schema identifiers are nonzero lowercase hexadecimal bytes32 values. Generate and persist opaque identifiers. Keep issuer and recipient account references separate from public wallet addresses. Keep the canonical payload, salt, recipient data and private claims in protected storage.

- `schema` contains a stable schema ID and a positive uint32 version.
- `issuedAt` is a UTC ISO 8601 timestamp with milliseconds. It records the credential's issue date. The contract separately records its anchoring time.
- `expiresAt` is either `null` or a UTC ISO 8601 timestamp ending in `.000Z` after `issuedAt`. Pass the corresponding Unix second to the contract. Pass zero for a null expiry.
- `claims` includes title, recipient name, description and ordered skill tags. Use `null` for missing grade, assessment and document digest. A grade or score is a string, so formatting such as `95.00` remains part of the commitment.
- Digest source documents before issuance when the template calls for a document reference. Use a lowercase 32-byte digest in `documentDigest`. Document hashing uses SHA-256 over the raw source bytes. Storage URLs and generated certificate PDFs stay outside this field.
- Generate a fresh random 32-byte salt for each credential using `makeCredentialSalt`. Persist it with the frozen payload. Never share it through a public response.

Validate the payload with `credentialPayloadV1`, canonicalize it with [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785), and apply [Keccak-256](https://docs.ethers.org/v6/api/crypto/#keccak256) to the UTF-8 bytes. The payload preserves Unicode code points and array order. Never trim, normalize, reorder or replace fields after freezing the payload. Golden vectors in `packages/shared/test/credential-vectors.json` include exact canonical strings and independently computed digests.

## Registry interfaces

| Registry   | Phase 3 responsibilities                                                                                                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issuer     | Limit registration and suspension to platform authority. Let an active institution administrator update issuer permissions using the issuance and revocation bits. Preserve administrator revocation authority after suspension.                                                      |
| Schema     | Register nonzero commitments at unique institution, schema and version keys. Require active institution administrator authority. Preserve existing registrations after later template approvals or institution suspension.                                                            |
| Credential | Enforce active issuer authorization and a registered schema at issuance. Reject reused IDs and commitments. Record the issuer and block timestamp. Keep revocation irreversible and available to authorized administrators or the audited recovery role even when issuance is paused. |

The interfaces live in `packages/contracts/contracts/interfaces`. The package build generates ABIs and bytecode from the implementations. The indexer verifies the destination, sender, calldata, event topic and canonical block before updating an intent.

## Transaction tracking

These states track transaction intents. Credential lifecycle status is stored separately.

| State                | Evidence required                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `AWAITING_SIGNATURE` | An intent exists and is awaiting the wallet.                                                                         |
| `SUBMITTED`          | The intended transaction or a verified replacement has a transaction hash.                                           |
| `CONFIRMING`         | The transaction has a successful receipt with the expected event. More confirmations are required.                   |
| `CONFIRMED`          | The verified receipt and event meet the configured confirmation count.                                               |
| `UNRESOLVED`         | A timeout, RPC loss, ambiguous wallet response or reorg leaves the outcome uncertain. Reconcile before resubmitting. |
| `REVERTED`           | A verified receipt for the intent recorded a revert and meets the confirmation policy.                               |
| `SUPERSEDED`         | A different, confirmed transaction consumed the expected sender nonce.                                               |
| `CANCELLED`          | The wallet refused or abandoned an intent and there is evidence no transaction was broadcast.                        |

An observed reorg can move a previously confirmed, reverted or superseded intent back to unresolved. Retain candidate hashes and prior observations, deduplicate chain logs and recompute the credential projection from canonical events. A missing receipt alone leaves the transaction unresolved. The helper `canTransitionTransaction` validates edges. The worker must enforce the evidence rules before calling it.

## Deployment configuration

| Network          | Chain ID   | RPC                                         |
| ---------------- | ---------- | ------------------------------------------- |
| Local Hardhat    | `31337`    | Loopback, typically `http://127.0.0.1:8545` |
| Ethereum Sepolia | `11155111` | Server-side provider URL                    |

See [Ethereum’s network documentation](https://ethereum.org/developers/docs/networks/) for Sepolia. Copy `packages/contracts/deployments/manifest.example.json` after deployment and fill in the three addresses and each deployment block. Set the selected network, chain ID and a positive confirmation count. Use a single confirmation for the local example. Set the testnet confirmation count as part of the deployment decision.

The server reads `CHAIN_RPC_URL` and `CHAIN_DEPLOYMENT_MANIFEST`, validates the manifest, checks the provider chain and verifies that the three registry addresses have bytecode at the confirmed block. The example manifest has empty values until actual deployment and fails runtime validation as written. Keep RPC credentials and signing keys out of committed manifests.

## Worker recovery

The indexer stores a block number and block hash per deployment. On a mismatch it withdraws affected projections and replays from the first registry deployment block. Receipt observations and indexed event matches are stored separately from the private credential payload. MongoDB stores the delivery outbox and PDF artifacts so a process restart can resume work. SMTP delivery retries use a stable message ID. Operate one active indexer per manifest.
