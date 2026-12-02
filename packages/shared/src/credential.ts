import canonicalize from "canonicalize";
import { hexlify, keccak256, randomBytes, toUtf8Bytes } from "ethers";
import { z } from "zod";

const bytes32 = z
  .string()
  .regex(/^0x[0-9a-f]{64}$/)
  .refine(
    (value) => value !== `0x${"0".repeat(64)}`,
    "Expected a nonzero 32-byte value",
  );
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine(
      (value) => !/[\uD800-\uDFFF]/u.test(value),
      "Expected well-formed Unicode",
    );
const utcMillis = z.iso.datetime({ precision: 3 });
const utcWholeSeconds = utcMillis.refine(
  (value) => value.endsWith(".000Z"),
  "Expiry must use whole UTC seconds",
);

export const credentialPayloadV1 = z
  .strictObject({
    format: z.literal("skill-trust:credential:v1"),
    credentialId: bytes32,
    institutionId: bytes32,
    issuerId: bytes32,
    recipientId: bytes32,
    schema: z.strictObject({
      id: bytes32,
      version: z.number().int().min(1).max(0xffffffff),
    }),
    issuedAt: utcMillis,
    expiresAt: utcWholeSeconds.nullable(),
    salt: bytes32,
    claims: z.strictObject({
      title: text(120).refine(
        (value) => value.trim().length > 0,
        "Title is required",
      ),
      recipientName: text(120).refine(
        (value) => value.trim().length > 0,
        "Recipient name is required",
      ),
      description: text(1000),
      skills: z
        .array(text(40).refine((value) => value.trim().length > 0))
        .max(12),
      gradeOrScore: text(120).nullable(),
      assessment: text(2000).nullable(),
      documentDigest: bytes32.nullable(),
    }),
  })
  .refine(
    ({ expiresAt, issuedAt }) =>
      expiresAt === null || Date.parse(expiresAt) > Date.parse(issuedAt),
    { path: ["expiresAt"], message: "Expiry must be after the issue date" },
  );

export type CredentialPayloadV1 = z.infer<typeof credentialPayloadV1>;

export function makeCredentialSalt(): string {
  return hexlify(randomBytes(32));
}

export function canonicalCredential(input: unknown): string {
  const payload = credentialPayloadV1.parse(input);
  const normalized = canonicalize(payload);
  if (normalized === undefined)
    throw new Error("Credential payload could not be canonicalized.");
  return normalized;
}

export function credentialCommitment(input: unknown): string {
  return keccak256(toUtf8Bytes(canonicalCredential(input)));
}
