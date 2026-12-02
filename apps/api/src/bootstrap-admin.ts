import { isEmail } from "class-validator";
import { connect, disconnect } from "mongoose";
import { Account } from "./accounts";
import { loadConfig } from "./config";
import { hashPassword } from "./password";

async function createAdmin() {
  const email = process.env.SKILL_TRUST_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SKILL_TRUST_ADMIN_PASSWORD;
  if (
    !email ||
    !isEmail(email) ||
    email.length > 254 ||
    !password ||
    password.length < 16 ||
    password.length > 128
  ) {
    throw new Error(
      "Supply a valid administrator email and a password of 16 to 128 characters.",
    );
  }
  await connect(loadConfig().mongoUri, { serverSelectionTimeoutMS: 5000 });
  await Account.init();
  try {
    await Account.create({
      name: "Platform administrator",
      accountType: "platform_admin",
      email,
      emailVerified: true,
      passwordHash: await hashPassword(password),
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new Error(
        "That email already belongs to an account. Choose a dedicated administrator email.",
      );
    }
    throw error;
  }
  console.log("Platform administrator created.");
}

createAdmin()
  .catch((error: unknown) => {
    const message =
      error instanceof Error && error.constructor === Error
        ? error.message
        : "Check database connectivity and configuration.";
    console.error(`Administrator setup failed. ${message}`);
    process.exitCode = 1;
  })
  .finally(() => disconnect());
