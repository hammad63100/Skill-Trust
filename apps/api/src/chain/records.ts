import { randomBytes } from "node:crypto";
import { model, Schema } from "mongoose";

const kinds = [
  "REGISTER",
  "SUSPEND",
  "PERMISSIONS",
  "SCHEMA",
  "ISSUE",
  "REVOKE",
] as const;
export type IntentKind = (typeof kinds)[number];
export function opaqueId() {
  return `0x${randomBytes(32).toString("hex")}`;
}

export const ChainReference = model(
  "ChainReference",
  new Schema({
    key: { type: String, required: true, unique: true },
    value: { type: String, required: true, unique: true },
  }),
);

export async function chainReference(key: string) {
  try {
    const result = await ChainReference.findOneAndUpdate(
      { key },
      { $setOnInsert: { value: opaqueId() } },
      { upsert: true, returnDocument: "after" },
    );
    return result.value;
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const stored = await ChainReference.findOne({ key });
    if (!stored) throw error;
    return stored.value;
  }
}

export const WalletLink = model(
  "WalletLink",
  new Schema(
    {
      account: { type: Schema.Types.ObjectId, required: true },
      chainId: { type: Number, required: true },
      address: { type: String, required: true },
    },
    { timestamps: true },
  )
    .index({ chainId: 1, account: 1 }, { unique: true })
    .index({ chainId: 1, address: 1 }, { unique: true }),
);

export const WalletChallenge = model(
  "WalletChallenge",
  new Schema({
    account: { type: Schema.Types.ObjectId, required: true },
    chainId: { type: Number, required: true },
    address: { type: String, required: true },
    message: { type: String, required: true },
    expires: { type: Date, required: true, expires: 0 },
  }),
);

export const ChainIntent = model(
  "ChainIntent",
  new Schema(
    {
      network: { type: String, required: true },
      actor: { type: Schema.Types.ObjectId, required: true },
      institution: { type: Schema.Types.ObjectId, required: true },
      kind: { type: String, enum: kinds, required: true },
      idempotencyKey: { type: String, required: true },
      fingerprint: { type: String, required: true },
      callKey: { type: String, required: true },
      from: { type: String, required: true },
      to: { type: String, required: true },
      data: { type: String, required: true },
      eventTopic: { type: String, required: true },
      firstPossibleBlock: { type: Number, required: true },
      state: { type: String, required: true, default: "AWAITING_SIGNATURE" },
      candidateHash: String,
      transactionHash: String,
      nonce: Number,
      confirmedBlock: Number,
      blockHash: String,
      recipient: { type: Schema.Types.ObjectId, immutable: true },
      credentialId: { type: String, immutable: true },
      credentialPayload: { type: String, immutable: true },
      targetCredentialId: { type: String, immutable: true },
      revocationReason: { type: String, immutable: true },
      notificationSentAt: Date,
      notificationRetryAt: Date,
      notificationLease: String,
    },
    { timestamps: true },
  )
    .index(
      { network: 1, actor: 1, kind: 1, idempotencyKey: 1 },
      { unique: true },
    )
    .index({ network: 1, callKey: 1 })
    .index({ network: 1, state: 1, candidateHash: 1 })
    .index({ network: 1, recipient: 1, state: 1 })
    .index({ network: 1, targetCredentialId: 1, state: 1 })
    .index({ credentialId: 1 }, { unique: true, sparse: true }),
);

export type Intent = InstanceType<typeof ChainIntent>;

export const ChainCheckpoint = model(
  "ChainCheckpoint",
  new Schema({
    network: { type: String, required: true, unique: true },
    block: { type: Number, required: true },
    hash: { type: String, required: true },
  }),
);

export const Certificate = model(
  "Certificate",
  new Schema({
    intent: { type: Schema.Types.ObjectId, required: true, unique: true },
    pdf: { type: Buffer, required: true },
  }),
);
