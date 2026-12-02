import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  NotFoundException,
  Post,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { IsIn, Matches } from "class-validator";
import { id, ZeroHash } from "ethers";
import type { Types } from "mongoose";
import { authenticatedAccount } from "../account-access";
import { Account } from "../accounts";
import { InstitutionApplication } from "../institutions";
import { IssuerMembership } from "../issuers";
import { CredentialTemplate } from "../templates";
import { issuerAbi, schemaAbi } from "./abi";
import { intentView, saveIntent } from "./intents";
import { chainReference, WalletLink, type IntentKind } from "./records";
import { ChainService, eventTopic } from "./service";

const actions = ["REGISTER", "SUSPEND", "PERMISSIONS", "SCHEMA"] as const;
class GovernanceInput {
  @IsIn(actions)
  kind!: (typeof actions)[number];
  @Matches(/^[0-9a-f]{24}$/)
  recordId!: string;
  @Matches(/^[0-9a-f-]{36}$/)
  requestId!: string;
}

type GovernanceRow = {
  recordId: string;
  label: string;
  kind: Exclude<IntentKind, "ISSUE">;
  institution: Types.ObjectId;
  state: "READY" | "CONFIRMED" | "BLOCKED";
  reason?: string;
  call?: { to: string; data: string; eventTopic: string };
};

export function templateCommitment(template: {
  title: string;
  credentialType: string;
  description: string;
  skills: string[];
  optionalFields: string[];
}) {
  return id(
    JSON.stringify([
      "skill-trust:schema:v1",
      template.title,
      template.credentialType,
      template.description,
      template.skills,
      template.optionalFields,
    ]),
  );
}

@Controller("chain/governance")
export class GovernanceController {
  constructor(
    private readonly jwt: JwtService,
    private readonly service: ChainService,
  ) {}

  private async context(auth?: string) {
    const account = await authenticatedAccount(this.jwt, auth);
    if (
      account.accountType !== "platform_admin" &&
      account.accountType !== "institution"
    ) {
      throw new ForbiddenException("An administrator account is required.");
    }
    const chain = await this.service.confirmedHead();
    const wallet = await WalletLink.findOne({
      account: account._id,
      chainId: chain.manifest.chainId,
    });
    if (!wallet)
      throw new ForbiddenException(
        "Link a wallet before preparing blockchain actions.",
      );
    return { account, chain, wallet: wallet.address };
  }

  private async rows(
    context: Awaited<ReturnType<GovernanceController["context"]>>,
  ): Promise<GovernanceRow[]> {
    const { account, chain, wallet } = context;
    const overrides = { blockTag: chain.block };
    const issuerTarget = chain.manifest.registries.issuer.address;
    const schemaTarget = chain.manifest.registries.schema.address;
    if (account.accountType === "platform_admin") {
      const role = await chain.issuer.PLATFORM_ROLE(overrides);
      if (!(await chain.issuer.hasRole(role, wallet, overrides)))
        throw new ForbiddenException(
          "The linked wallet lacks the platform role.",
        );
      const organizations = await InstitutionApplication.find({
        status: { $in: ["APPROVED", "SUSPENDED"] },
      }).sort({ createdAt: -1 });
      return Promise.all(
        organizations.map(async (organization): Promise<GovernanceRow> => {
          const ref = await chainReference(`institution:${organization.id}`);
          const active = (await chain.issuer.isInstitutionActive(
            ref,
            overrides,
          )) as boolean;
          const base = {
            recordId: organization.id,
            institution: organization._id,
            label: organization.name,
          };
          if (organization.status === "SUSPENDED") {
            return {
              ...base,
              kind: "SUSPEND",
              state: active ? "READY" : "CONFIRMED",
              call: active
                ? {
                    to: issuerTarget,
                    data: issuerAbi.encodeFunctionData("suspendInstitution", [
                      ref,
                    ]),
                    eventTopic: eventTopic(issuerAbi, "InstitutionSuspended"),
                  }
                : undefined,
            };
          }
          const applicantWallet = await WalletLink.findOne({
            account: organization.applicant,
            chainId: chain.manifest.chainId,
          });
          if (!applicantWallet)
            return {
              ...base,
              kind: "REGISTER",
              state: "BLOCKED",
              reason: "The institution administrator must link a wallet.",
            };
          if (active) {
            const matches = await chain.issuer.isInstitutionAdministrator(
              ref,
              applicantWallet.address,
              overrides,
            );
            return {
              ...base,
              kind: "REGISTER",
              state: matches ? "CONFIRMED" : "BLOCKED",
              reason: matches
                ? undefined
                : "A different administrator is registered on-chain.",
            };
          }
          return {
            ...base,
            kind: "REGISTER",
            state: "READY",
            call: {
              to: issuerTarget,
              data: issuerAbi.encodeFunctionData("registerInstitution", [
                ref,
                applicantWallet.address,
              ]),
              eventTopic: eventTopic(issuerAbi, "InstitutionRegistered"),
            },
          };
        }),
      );
    }

    const organization = await InstitutionApplication.findOne({
      applicant: account._id,
      status: "APPROVED",
    });
    if (!organization) return [];
    const org = await chainReference(`institution:${organization.id}`);
    const [active, admin] = await Promise.all([
      chain.issuer.isInstitutionActive(org, overrides),
      chain.issuer.isInstitutionAdministrator(org, wallet, overrides),
    ]);
    if (!active || !admin)
      return [
        {
          recordId: organization.id,
          institution: organization._id,
          label: organization.name,
          kind: "REGISTER",
          state: "BLOCKED",
          reason: "Platform registration and its confirmations are required.",
        },
      ];

    const [memberships, templates] = await Promise.all([
      IssuerMembership.find({
        institution: organization._id,
        state: { $in: ["ACCEPTED", "REMOVED"] },
      }),
      CredentialTemplate.find({
        institution: organization._id,
        approvedAt: { $exists: true },
      }),
    ]);
    const roster = await Promise.all(
      memberships.map(async (membership): Promise<GovernanceRow> => {
        const base = {
          recordId: membership.id,
          institution: organization._id,
          label: membership.email,
          kind: "PERMISSIONS" as const,
        };
        const member = await Account.findOne({
          email: membership.email,
          emailVerified: true,
        }).select("_id");
        const memberWallet =
          member &&
          (await WalletLink.findOne({
            account: member._id,
            chainId: chain.manifest.chainId,
          }));
        if (!memberWallet)
          return {
            ...base,
            state: "BLOCKED",
            reason: "The issuer must link a wallet.",
          };
        const permissions =
          membership.state === "REMOVED"
            ? 0
            : (membership.permissions.includes("ISSUE_CREDENTIAL") ? 1 : 0) |
              (membership.permissions.includes("REVOKE_CREDENTIAL") ? 2 : 0);
        const recorded = Number(
          await chain.issuer.issuerPermissions(
            org,
            memberWallet.address,
            overrides,
          ),
        );
        if (permissions === recorded) return { ...base, state: "CONFIRMED" };
        return {
          ...base,
          state: "READY",
          call: {
            to: issuerTarget,
            data: issuerAbi.encodeFunctionData("setIssuerPermissions", [
              org,
              memberWallet.address,
              permissions,
            ]),
            eventTopic: eventTopic(issuerAbi, "IssuerPermissionsSet"),
          },
        };
      }),
    );
    const schemas = await Promise.all(
      templates.map(async (template): Promise<GovernanceRow> => {
        const base = {
          recordId: template.id,
          institution: organization._id,
          label: `${template.title} · v${template.version}`,
          kind: "SCHEMA" as const,
        };
        const schema = await chainReference(`schema:${template.templateId}`);
        const commitment = templateCommitment(template);
        const actual = await chain.schema.schemaCommitment(
          org,
          schema,
          template.version,
          overrides,
        );
        if (actual === commitment) return { ...base, state: "CONFIRMED" };
        if (actual !== ZeroHash)
          return {
            ...base,
            state: "BLOCKED",
            reason: "The on-chain schema commitment differs.",
          };
        return {
          ...base,
          state: "READY",
          call: {
            to: schemaTarget,
            data: schemaAbi.encodeFunctionData("registerSchema", [
              org,
              schema,
              template.version,
              commitment,
            ]),
            eventTopic: eventTopic(schemaAbi, "SchemaRegistered"),
          },
        };
      }),
    );
    return [...roster, ...schemas];
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(@Headers("authorization") auth?: string) {
    const rows = await this.rows(await this.context(auth));
    return {
      actions: rows.map(({ recordId, label, kind, state, reason }) => ({
        recordId,
        label,
        kind,
        state,
        reason,
      })),
    };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async prepare(
    @Body() input: GovernanceInput,
    @Headers("authorization") auth?: string,
  ) {
    const context = await this.context(auth);
    const row = (await this.rows(context)).find(
      (candidate) =>
        candidate.recordId === input.recordId && candidate.kind === input.kind,
    );
    if (!row) throw new NotFoundException("Blockchain action not found.");
    if (!row.call || row.state !== "READY")
      throw new ConflictException("This blockchain action is not ready.");
    const record = await saveIntent(this.service, {
      actor: context.account._id,
      institution: row.institution,
      kind: row.kind,
      idempotencyKey: input.requestId,
      fingerprint: id(row.call.data),
      from: context.wallet,
      ...row.call,
    });
    return intentView(record, context.chain.manifest.chainId);
  }
}
