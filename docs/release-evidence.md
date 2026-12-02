# Local release evidence

Verified December 2, 2026 on disposable Hardhat, MongoDB and SMTP services. The browser tests used a production Next.js build and controlled API responses.

| Check                | Evidence                                                                                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build and lint       | Workspace production build and lint passed.                                                                                                                                                                         |
| Contracts            | Registry tests passed. The explorer source bundle reproduced the deployment bytecode. A fresh local deployment matched the expected runtime bytecode and registry links.                                            |
| Credential lifecycle | Wallet-linked issuance, student PDF delivery and notification passed. The test also covered a replaced transaction, RPC outage, worker restart and reorganization.                                                  |
| Verification         | Valid, expired, pending, missing, altered and revoked credentials produced the expected statuses. Institutional suspension preserved historical issuance evidence. RPC failure returned HTTP 503.                   |
| Consent and reports  | Public output excluded private recipient data. Only selected fields were exposed by a private link. Expired and revoked links were denied. Employer report downloads were restricted to their owner.                |
| Browser              | Chrome checks at 360 px and 1280 px passed, including keyboard submission, verification errors, privacy headers, report download and automated axe checks on the tested views.                                      |
| Timing               | Five sequential local verification requests completed in 263, 276, 303, 315 and 335 ms. These are local samples and do not establish hosted latency or availability.                                                |
| Demo and smoke       | Created five synthetic demo accounts. A second seed preserved them. A smoke check passed against the running local web app, API and registry for health, share privacy headers and the unknown-credential response. |

## Hosted sign-off

P4-07 and the hosted portion of P4-08 remain open. The release environment has not been supplied. Record the actual Sepolia deployment and explorer verification, hosted HTTPS and SMTP checks, valid and revoked smoke fixtures, and backup and restore evidence using the [release runbook](release-runbook.md). The Compose file has been formatted and reviewed locally. Its container rollout has not been exercised on a Docker host.
