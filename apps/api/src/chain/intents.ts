import { ConflictException, NotFoundException } from "@nestjs/common";
import type { Types } from "mongoose";
import { ChainIntent, type Intent, type IntentKind } from "./records";
import { type ChainService, transactionKey } from "./service";

export function intentView(record: Intent, chainId: number) {
  return {
    id: record.id,
    kind: record.kind,
    state: record.state,
    transactionHash: record.transactionHash ?? record.candidateHash ?? null,
    credentialId: record.credentialId ?? record.targetCredentialId ?? null,
    createdAt: record.createdAt.toISOString(),
    transaction: {
      chainId,
      from: record.from,
      to: record.to,
      data: record.data,
    },
  };
}

export async function saveIntent(
  service: ChainService,
  input: {
    actor: Types.ObjectId;
    institution: Types.ObjectId;
    kind: IntentKind;
    idempotencyKey: string;
    fingerprint: string;
    from: string;
    to: string;
    data: string;
    eventTopic: string;
    recipient?: Types.ObjectId;
    credentialId?: string;
    credentialPayload?: string;
    targetCredentialId?: string;
    revocationReason?: string;
  },
) {
  const chain = await service.ready();
  const key = {
    network: chain.key,
    actor: input.actor,
    kind: input.kind,
    idempotencyKey: input.idempotencyKey,
  };
  const firstPossibleBlock = (await chain.provider.getBlockNumber()) + 1;
  try {
    const record = await ChainIntent.findOneAndUpdate(
      key,
      {
        $setOnInsert: {
          ...input,
          firstPossibleBlock,
          callKey: transactionKey(input.from, input.to, input.data),
        },
      },
      { upsert: true, returnDocument: "after" },
    );
    if (record.fingerprint !== input.fingerprint)
      throw new ConflictException(
        "This request key is already in use for different data.",
      );
    return record;
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const record = await ChainIntent.findOne(key);
    if (!record || record.fingerprint !== input.fingerprint) {
      throw new ConflictException(
        "This request key is already in use for different data.",
      );
    }
    return record;
  }
}

export async function ownedIntent(
  service: ChainService,
  id: string,
  actor: Types.ObjectId,
) {
  if (!/^[0-9a-f]{24}$/.test(id))
    throw new NotFoundException("Transaction intent not found.");
  const record = await ChainIntent.findOne({
    _id: id,
    actor,
    network: service.configured().key,
  });
  if (!record) throw new NotFoundException("Transaction intent not found.");
  return record;
}
