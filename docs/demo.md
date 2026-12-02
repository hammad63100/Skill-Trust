# Local Skill Trust demo

Use a disposable MongoDB database and local Hardhat chain. The demo seeder creates verified synthetic accounts without sending email. It accepts only a loopback MongoDB URI with a database name starting with `skill_trust_demo`.

```powershell
$env:DEMO_MONGODB_URI = 'mongodb://127.0.0.1:27017/skill_trust_demo?replicaSet=rs0'
$env:SKILL_TRUST_DEMO_PASSWORD = Read-Host 'Demo password (at least 16 characters)' -MaskInput
try {
  pnpm --filter @skill-trust/api seed:demo
} finally {
  Remove-Item Env:SKILL_TRUST_DEMO_PASSWORD
}
```

Set the application `MONGODB_URI` to the demo URI before starting the app. Use the password chosen above for these local accounts:

| Account                   | Email                         | Use                                                             |
| ------------------------- | ----------------------------- | --------------------------------------------------------------- |
| Platform administrator    | demo.admin@example.test       | Reviews the application and registers the institution           |
| Institution administrator | demo.institution@example.test | Invites issuer, registers the template and revokes a credential |
| Issuer                    | demo.issuer@example.test      | Accepts invitation and issues credentials                       |
| Student                   | demo.student@example.test     | Downloads the credential and creates a private link             |
| Employer                  | demo.employer@example.test    | Checks credentials and downloads reports                        |

Use the local deployment steps in the README to register **Example Academy** and approve a **TypeScript Foundations** template. Issue one credential for the student to share and a second credential for the institution to revoke. The employer downloads reports for both. Verify both public QR URLs and check that the registration, issuance and revocation appear in **Operations and audit**.

Keep the demo database and these accounts local. For a hosted demo, register separate accounts with controlled addresses and use synthetic names and evidence.
