import { connect, disconnect } from "mongoose";
import { Account } from "./accounts";
import { hashPassword } from "./password";

const accounts = [
  ["platform_admin", "admin", "Demo Platform Administrator"],
  ["institution", "institution", "Demo Academy Administrator"],
  ["student", "issuer", "Demo Issuer"],
  ["student", "student", "Demo Credential Recipient"],
  ["employer", "employer", "Demo Employer"],
] as const;

async function seed() {
  const uri = process.env.DEMO_MONGODB_URI;
  const password = process.env.SKILL_TRUST_DEMO_PASSWORD;
  if (
    !uri ||
    !password ||
    password.length < 16 ||
    password.length > 128 ||
    process.env.NODE_ENV === "production"
  ) {
    throw new Error(
      "Demo setup requires a local demo database and a password of 16 to 128 characters.",
    );
  }
  const url = new URL(uri);
  if (
    url.protocol !== "mongodb:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    !/^\/skill_trust_demo(?:_[a-z0-9]+)?$/.test(url.pathname)
  ) {
    throw new Error(
      "Use a loopback MongoDB database named skill_trust_demo or skill_trust_demo_<suffix>.",
    );
  }
  await connect(uri, { serverSelectionTimeoutMS: 5000 });
  await Account.init();
  const passwordHash = await hashPassword(password);
  for (const [accountType, handle, name] of accounts) {
    const email = `demo.${handle}@example.test`;
    const result = await Account.updateOne(
      { email },
      {
        $setOnInsert: { name, emailVerified: true, passwordHash, accountType },
      },
      { upsert: true },
    );
    console.log(
      `${email} (${result.upsertedCount ? "created" : "already exists"})`,
    );
  }
}

seed()
  .catch((failure: unknown) => {
    const message =
      failure instanceof Error && failure.constructor === Error
        ? failure.message
        : "Check the local demo database configuration.";
    console.error(`Demo setup failed. ${message}`);
    process.exitCode = 1;
  })
  .finally(() => disconnect());
