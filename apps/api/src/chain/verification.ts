import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Injectable,
  Param,
  ServiceUnavailableException,
} from "@nestjs/common";
import { credentialCommitment, credentialPayloadV1 } from "@skill-trust/shared";
import { ZeroHash } from "ethers";
import { InstitutionApplication } from "../institutions";
import { CredentialTemplate } from "../templates";
import { credentialAbi } from "./abi";
import { templateCommitment } from "./governance";
import { ChainIntent, ChainReference, type Intent } from "./records";
import { ChainService, transactionKey } from "./service";

const pending = new Set([
  "AWAITING_SIGNATURE",
  "SUBMITTED",
  "CONFIRMING",
  "UNRESOLVED",
]);
export function credentialId(value: string) {
  if (!/^0x[0-9a-f]{64}$/i.test(value))
    throw new BadRequestException("Enter a credential ID or verification URL.");
  return value.toLowerCase();
}

export const verificationStatuses = [
  "VALID",
  "REVOKED",
  "EXPIRED",
  "INVALID",
  "NOT_FOUND",
  "PENDING",
] as const;
export type VerificationResult = {
  credentialId: string;
  checkedAt: string;
  status: (typeof verificationStatuses)[number];
  network: string;
  chainId: number;
  title?: string;
  institution?: string;
  issuedAt?: string;
  expiresAt?: string | null;
  transactionHash?: string;
  institutionActive?: boolean;
};

function parsePayload(record: Intent) {
  try {
    return credentialPayloadV1.parse(
      JSON.parse(record.credentialPayload ?? "null"),
    );
  } catch {
    return undefined;
  }
}

@Injectable()
export class VerificationService {
  constructor(private readonly service: ChainService) {}

  async evaluate(value: string): Promise<VerificationResult> {
    const id = credentialId(value);
    const chain = await this.service.confirmedHead();
    const checkedAt = new Date().toISOString();
    const base = {
      credentialId: id,
      checkedAt,
      chainId: chain.manifest.chainId,
      network: chain.manifest.network,
    };
    const result = (
      status: VerificationResult["status"],
    ): VerificationResult => ({ ...base, status });
    const rpc = async <T>(operation: () => Promise<T>) => {
      try {
        return await operation();
      } catch {
        throw new ServiceUnavailableException(
          "Verification is temporarily unavailable. Try again.",
        );
      }
    };
    const anchor = await rpc(() => chain.provider.getBlock(chain.block));
    if (!anchor?.hash)
      throw new ServiceUnavailableException(
        "The confirmation block is unavailable.",
      );
    const [record, registered, latest] = await Promise.all([
      ChainIntent.findOne({
        network: chain.key,
        credentialId: id,
        kind: "ISSUE",
      }),
      rpc(() => chain.credential.getCredential(id, { blockTag: chain.block })),
      rpc(() => chain.credential.getCredential(id)),
    ]);
    const stable = async () => {
      if (
        (await rpc(() => chain.provider.getBlock(chain.block)))?.hash !==
        anchor.hash
      ) {
        throw new ServiceUnavailableException(
          "The chain changed during verification. Try again.",
        );
      }
    };
    if (registered.commitment === ZeroHash) {
      await stable();
      if (
        latest.commitment !== ZeroHash ||
        (record && pending.has(record.state))
      )
        return result("PENDING");
      return result(record ? "INVALID" : "NOT_FOUND");
    }
    const revoked = registered.revokedAt > 0n;
    if (!record || record.state !== "CONFIRMED") {
      await stable();
      return result(revoked ? "REVOKED" : record ? "PENDING" : "INVALID");
    }
    const payload = parsePayload(record);
    if (
      !payload ||
      payload.credentialId !== id ||
      credentialCommitment(payload) !== registered.commitment ||
      payload.institutionId !== registered.institutionId ||
      payload.schema.id !== registered.schemaId ||
      BigInt(payload.schema.version) !== registered.schemaVersion ||
      BigInt(payload.expiresAt ? Date.parse(payload.expiresAt) / 1000 : 0) !==
        registered.expiresAt ||
      !record.transactionHash ||
      record.confirmedBlock == null
    ) {
      await stable();
      return result(revoked ? "REVOKED" : "INVALID");
    }
    if (record.confirmedBlock > chain.block)
      return result(revoked ? "REVOKED" : "PENDING");

    const schemaRef = await ChainReference.findOne({
      value: payload.schema.id,
    }).select("key");
    const schemaKey = /^schema:([0-9a-f]{24})$/.exec(schemaRef?.key ?? "")?.[1];
    const hash = record.transactionHash;
    const [receipt, transaction, organization, schema, template, active] =
      await Promise.all([
        rpc(() => chain.provider.getTransactionReceipt(hash)),
        rpc(() => chain.provider.getTransaction(hash)),
        InstitutionApplication.findById(record.institution).select(
          "name status",
        ),
        rpc(() =>
          chain.schema.schemaCommitment(
            payload.institutionId,
            payload.schema.id,
            payload.schema.version,
            { blockTag: chain.block },
          ),
        ),
        schemaKey &&
          CredentialTemplate.findOne({
            institution: record.institution,
            templateId: schemaKey,
            version: payload.schema.version,
            approvedAt: { $exists: true },
          }),
        rpc(() =>
          chain.issuer.isInstitutionActive(payload.institutionId, {
            blockTag: chain.block,
          }),
        ),
      ]);
    await stable();
    if (
      !receipt ||
      !transaction ||
      receipt.blockHash !== record.blockHash ||
      receipt.blockNumber !== record.confirmedBlock
    ) {
      if (revoked) return result("REVOKED");
      throw new ServiceUnavailableException(
        "Issuance history is reconciling. Try again.",
      );
    }
    // A successful event from the authorized registry proves authority at issuance, even after suspension.
    const proof =
      receipt.status === 1 &&
      transaction.to &&
      Number(transaction.chainId) === chain.manifest.chainId &&
      transactionKey(transaction.from, transaction.to, transaction.data) ===
        record.callKey &&
      transaction.from.toLowerCase() ===
        String(registered.issuer).toLowerCase() &&
      receipt.logs.some((log) => {
        if (
          log.address.toLowerCase() !==
          chain.manifest.registries.credential.address.toLowerCase()
        )
          return false;
        const event = credentialAbi.parseLog(log);
        return (
          event?.name === "CredentialIssued" &&
          event.args.credentialId === id &&
          event.args.institutionId === registered.institutionId &&
          event.args.commitment === registered.commitment &&
          String(event.args.issuer).toLowerCase() ===
            String(registered.issuer).toLowerCase()
        );
      });
    if (!proof || !template || schema !== templateCommitment(template))
      return result(revoked ? "REVOKED" : "INVALID");
    const status = revoked
      ? "REVOKED"
      : latest.revokedAt > 0n || latest.commitment !== registered.commitment
        ? "PENDING"
        : payload.expiresAt &&
            Date.parse(payload.expiresAt) <= Date.parse(checkedAt)
          ? "EXPIRED"
          : "VALID";
    return {
      ...base,
      status,
      title: template.title,
      institution: organization?.name ?? "Institution",
      issuedAt: payload.issuedAt,
      expiresAt: payload.expiresAt,
      transactionHash: hash,
      institutionActive:
        Boolean(active) && organization?.status !== "SUSPENDED",
    };
  }
}

@Controller("verification")
export class PublicVerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Get(":id")
  @Header("Cache-Control", "no-store")
  verify(@Param("id") id: string) {
    return this.verification.evaluate(id);
  }
}
