import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Header,
  Headers,
  NotFoundException,
  Post,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { IsIn, IsUUID, Matches } from "class-validator";
import { id, ZeroHash } from "ethers";
import { authenticatedAccount } from "../account-access";
import { InstitutionApplication } from "../institutions";
import { IssuerMembership } from "../issuers";
import { credentialAbi } from "./abi";
import { readPayload } from "./credentials";
import { intentView, saveIntent } from "./intents";
import { ChainIntent, WalletLink } from "./records";
import { ChainService, eventTopic } from "./service";
import { credentialId } from "./verification";

const reasons = [
  "ISSUED_IN_ERROR",
  "INCORRECT_DETAILS",
  "REQUIREMENTS_NOT_MET",
  "OTHER",
] as const;
class RevocationInput {
  @Matches(/^0x[0-9a-f]{64}$/i)
  credentialId!: string;
  @IsIn(reasons)
  reason!: (typeof reasons)[number];
  @IsUUID("4")
  requestId!: string;
}

@Controller("chain/revocations")
export class RevocationController {
  constructor(
    private readonly jwt: JwtService,
    private readonly service: ChainService,
  ) {}

  @Post()
  @Header("Cache-Control", "no-store")
  async prepare(
    @Body() input: RevocationInput,
    @Headers("authorization") auth?: string,
  ) {
    const account = await authenticatedAccount(this.jwt, auth);
    const chain = await this.service.confirmedHead();
    const wallet = await WalletLink.findOne({
      account: account._id,
      chainId: chain.manifest.chainId,
    });
    if (!wallet)
      throw new ForbiddenException(
        "Link a wallet before revoking credentials.",
      );
    const target = credentialId(input.credentialId);
    const issue = await ChainIntent.findOne({
      network: chain.key,
      kind: "ISSUE",
      credentialId: target,
      state: "CONFIRMED",
    });
    if (!issue)
      throw new NotFoundException("An eligible credential was not found.");
    const scope = { blockTag: chain.block };
    const registered = await chain.credential.getCredential(target, scope);
    if (registered.commitment === ZeroHash)
      throw new NotFoundException("An eligible credential was not found.");

    let authorized = false;
    if (account.accountType === "platform_admin") {
      const role = await chain.credential.RECOVERY_ROLE(scope);
      authorized = await chain.credential.hasRole(role, wallet.address, scope);
    } else if (
      account.accountType === "institution" &&
      (await InstitutionApplication.exists({
        _id: issue.institution,
        applicant: account._id,
      }))
    ) {
      authorized = await chain.issuer.isInstitutionAdministrator(
        registered.institutionId,
        wallet.address,
        scope,
      );
    }
    if (
      !authorized &&
      issue.actor.equals(account._id) &&
      String(registered.issuer).toLowerCase() === wallet.address.toLowerCase()
    ) {
      const membership = await IssuerMembership.exists({
        institution: issue.institution,
        member: account._id,
        state: "ACCEPTED",
        permissions: "REVOKE_CREDENTIAL",
      });
      authorized =
        Boolean(membership) &&
        (await chain.issuer.canRevoke(
          registered.institutionId,
          wallet.address,
          scope,
        ));
    }
    if (!authorized)
      throw new NotFoundException("An eligible credential was not found.");
    const latest = await chain.credential.getCredential(target);
    if (registered.revokedAt > 0n || latest.revokedAt > 0n)
      throw new ConflictException(
        "This credential already has a recorded revocation.",
      );

    const record = await saveIntent(this.service, {
      actor: account._id,
      institution: issue.institution,
      recipient: issue.recipient ?? undefined,
      kind: "REVOKE",
      idempotencyKey: input.requestId,
      fingerprint: id(JSON.stringify([target, input.reason])),
      from: wallet.address,
      to: chain.manifest.registries.credential.address,
      data: credentialAbi.encodeFunctionData("revokeCredential", [target]),
      eventTopic: eventTopic(credentialAbi, "CredentialRevoked"),
      targetCredentialId: target,
      revocationReason: input.reason,
    });
    return {
      ...intentView(record, chain.manifest.chainId),
      confirmation: {
        title: readPayload(issue).claims.title,
        credentialId: target,
        reason: input.reason,
      },
    };
  }
}
