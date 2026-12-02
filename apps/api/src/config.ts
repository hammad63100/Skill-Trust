import { createHash } from "node:crypto";

function positivePort(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`${name} must be a valid port`);
  }
  return value;
}

export function loadConfig() {
  const secret = process.env.JWT_SECRET ?? "";
  if (
    Buffer.byteLength(secret) < 32 ||
    secret === "replace-with-at-least-32-random-bytes"
  ) {
    throw new Error("Set JWT_SECRET to at least 32 random bytes");
  }
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri || !/^mongodb(?:\+srv)?:\/\//.test(mongoUri)) {
    throw new Error("Set MONGODB_URI to a MongoDB connection URI");
  }
  const url = new URL(process.env.WEB_ORIGIN ?? "http://localhost:3000");
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.href !== url.origin + "/"
  ) {
    throw new Error("WEB_ORIGIN must be an HTTP(S) origin");
  }
  const rpc = process.env.CHAIN_RPC_URL;
  const manifest = process.env.CHAIN_DEPLOYMENT_MANIFEST;
  if (Boolean(rpc) !== Boolean(manifest)) {
    throw new Error(
      "Configure both CHAIN_RPC_URL and CHAIN_DEPLOYMENT_MANIFEST.",
    );
  }
  const auditRetentionDays = Number(process.env.AUDIT_RETENTION_DAYS ?? "30");
  if (
    !Number.isInteger(auditRetentionDays) ||
    auditRetentionDays < 1 ||
    auditRetentionDays > 365
  ) {
    throw new Error("AUDIT_RETENTION_DAYS must be between 1 and 365.");
  }
  const smtpUser = process.env.SMTP_USER;
  const smtpPassword = process.env.SMTP_PASSWORD;
  if (Boolean(smtpUser) !== Boolean(smtpPassword))
    throw new Error("Configure both SMTP_USER and SMTP_PASSWORD.");
  const bindHost = process.env.API_BIND_HOST ?? "127.0.0.1";
  if (!["127.0.0.1", "0.0.0.0"].includes(bindHost))
    throw new Error("API_BIND_HOST must be 127.0.0.1 or 0.0.0.0.");
  const trustProxy = Number(process.env.TRUST_PROXY_HOPS ?? "0");
  if (![0, 1].includes(trustProxy))
    throw new Error("TRUST_PROXY_HOPS must be 0 or 1.");
  return {
    port: positivePort("API_PORT", 3001),
    bindHost,
    trustProxy,
    mongoUri,
    origin: url.origin,
    jwtKey: createHash("sha256").update(secret).digest(),
    smtpHost: process.env.SMTP_HOST ?? "127.0.0.1",
    smtpPort: positivePort("SMTP_PORT", 1025),
    smtpAuth:
      smtpUser && smtpPassword
        ? { user: smtpUser, pass: smtpPassword }
        : undefined,
    smtpRequireTls: process.env.SMTP_REQUIRE_TLS === "true",
    smtpFrom:
      process.env.SMTP_FROM ?? "Skill Trust <no-reply@skill-trust.test>",
    chain:
      rpc && manifest
        ? {
            rpc,
            manifest,
            worker: process.env.CHAIN_WORKER_ENABLED !== "false",
          }
        : undefined,
    auditRetentionDays,
  };
}

export const CONFIG = Symbol("CONFIG");
export type AppConfig = ReturnType<typeof loadConfig>;
