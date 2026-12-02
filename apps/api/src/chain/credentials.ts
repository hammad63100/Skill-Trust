import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  NotFoundException,
  Param,
  Post,
  StreamableFile,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import { id } from "ethers";
import {
  canonicalCredential,
  credentialCommitment,
  credentialPayloadV1,
  makeCredentialSalt,
} from "@skill-trust/shared";
import { authenticatedAccount } from "../account-access";
import { Account } from "../accounts";
import { InstitutionApplication } from "../institutions";
import { IssuerMembership } from "../issuers";
import { CredentialTemplate } from "../templates";
import { credentialAbi } from "./abi";
import { templateCommitment } from "./governance";
import { intentView, saveIntent } from "./intents";
import {
  Certificate,
  ChainIntent,
  chainReference,
  opaqueId,
  WalletLink,
  type Intent,
} from "./records";
import { ChainService, eventTopic } from "./service";

class IssueInput {
  @Matches(/^[0-9a-f]{24}$/)
  templateVersionId!: string;
  @IsEmail()
  @MaxLength(254)
  recipientEmail!: string;
  @Matches(/^[0-9a-f-]{36}$/)
  requestId!: string;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  expiresOn?: string;
  @IsOptional()
  @IsString()
  @MaxLength(120)
  gradeOrScore?: string;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  assessment?: string;
  @IsOptional()
  @Matches(/^0x[0-9a-f]{64}$/)
  documentDigest?: string;
}

function expiryDate(value?: string) {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value ||
    parsed.getTime() <= Date.now()
  ) {
    throw new BadRequestException("Choose a future UTC expiry date.");
  }
  return parsed.toISOString();
}

export function readPayload(record: Intent) {
  return credentialPayloadV1.parse(
    JSON.parse(record.credentialPayload ?? "null"),
  );
}

@Controller("chain/credentials")
export class ChainCredentialsController {
  constructor(
    private readonly jwt: JwtService,
    private readonly service: ChainService,
  ) {}

  @Get("options")
  @Header("Cache-Control", "no-store")
  async options(@Headers("authorization") auth?: string) {
    const account = await authenticatedAccount(this.jwt, auth);
    const chain = await this.service.confirmedHead();
    const wallet = await WalletLink.findOne({
      account: account._id,
      chainId: chain.manifest.chainId,
    });
    if (!wallet) return { templates: [] };
    const memberships = await IssuerMembership.find({
      member: account._id,
      state: "ACCEPTED",
      permissions: "ISSUE_CREDENTIAL",
    });
    const organizations = await InstitutionApplication.find({
      _id: { $in: memberships.map((record) => record.institution) },
      status: "APPROVED",
    });
    const rows = await Promise.all(
      organizations.map(async (organization) => {
        const org = await chainReference(`institution:${organization.id}`);
        if (
          !(await chain.issuer.canIssue(org, wallet.address, {
            blockTag: chain.block,
          }))
        )
          return [];
        const schemas = await CredentialTemplate.find({
          institution: organization._id,
          approvedAt: { $exists: true },
        }).sort({ version: -1 });
        const available = await Promise.all(
          schemas.map(async (schema) => {
            const ref = await chainReference(`schema:${schema.templateId}`);
            const registered = await chain.schema.schemaCommitment(
              org,
              ref,
              schema.version,
              { blockTag: chain.block },
            );
            return registered === templateCommitment(schema)
              ? [
                  {
                    id: schema.id,
                    title: schema.title,
                    version: schema.version,
                    institution: organization.name,
                    optionalFields: schema.optionalFields,
                  },
                ]
              : [];
          }),
        );
        return available.flat();
      }),
    );
    return { templates: rows.flat() };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async prepare(
    @Body() input: IssueInput,
    @Headers("authorization") auth?: string,
  ) {
    const account = await authenticatedAccount(this.jwt, auth);
    const chain = await this.service.confirmedHead();
    const wallet = await WalletLink.findOne({
      account: account._id,
      chainId: chain.manifest.chainId,
    });
    if (!wallet)
      throw new ForbiddenException("Link a wallet before preparing issuance.");
    const template = await CredentialTemplate.findOne({
      _id: input.templateVersionId,
      approvedAt: { $exists: true },
    });
    const [organization, membership] = template
      ? await Promise.all([
          InstitutionApplication.findOne({
            _id: template.institution,
            status: "APPROVED",
          }),
          IssuerMembership.findOne({
            institution: template.institution,
            member: account._id,
            state: "ACCEPTED",
            permissions: "ISSUE_CREDENTIAL",
          }),
        ])
      : [null, null];
    if (!template || !organization || !membership)
      throw new NotFoundException(
        "An eligible template version was not found.",
      );
    const [institutionId, schemaId, issuerId] = await Promise.all([
      chainReference(`institution:${organization.id}`),
      chainReference(`schema:${template.templateId}`),
      chainReference(`account:${account.id}`),
    ]);
    const [canIssue, registered] = await Promise.all([
      chain.issuer.canIssue(institutionId, wallet.address, {
        blockTag: chain.block,
      }),
      chain.schema.schemaCommitment(institutionId, schemaId, template.version, {
        blockTag: chain.block,
      }),
    ]);
    if (!canIssue || registered !== templateCommitment(template))
      throw new ForbiddenException(
        "Issuer and template must be confirmed on-chain.",
      );

    const recipientEmail = input.recipientEmail.toLowerCase();
    const recipient = await Account.findOne({
      email: recipientEmail,
      accountType: "student",
      emailVerified: true,
      suspended: false,
    }).select("name");
    if (!recipient)
      throw new BadRequestException(
        "Use the email of an existing verified student account.",
      );
    const expiresAt = expiryDate(input.expiresOn);
    const gradeOrScore = input.gradeOrScore?.trim() || null;
    const assessment = input.assessment?.trim() || null;
    const documentDigest = input.documentDigest ?? null;
    if (
      (expiresAt && !template.optionalFields.includes("expiryDate")) ||
      (gradeOrScore && !template.optionalFields.includes("gradeOrScore")) ||
      (assessment && !template.optionalFields.includes("assessment")) ||
      (documentDigest && !template.optionalFields.includes("documentReference"))
    ) {
      throw new BadRequestException(
        "The selected template does not allow one of these fields.",
      );
    }
    const draftId = opaqueId();
    const draft = {
      format: "skill-trust:credential:v1",
      credentialId: draftId,
      institutionId,
      issuerId,
      recipientId: await chainReference(`account:${recipient.id}`),
      schema: { id: schemaId, version: template.version },
      issuedAt: new Date().toISOString(),
      expiresAt,
      salt: makeCredentialSalt(),
      claims: {
        title: template.title,
        recipientName: recipient.name,
        description: template.description,
        skills: template.skills,
        gradeOrScore,
        assessment,
        documentDigest,
      },
    };
    let credentialPayload: string;
    let commitment: string;
    try {
      credentialPayload = canonicalCredential(draft);
      commitment = credentialCommitment(draft);
    } catch {
      throw new BadRequestException(
        "The credential contains unsupported fields or text.",
      );
    }
    const expiresAtSeconds = expiresAt ? Date.parse(expiresAt) / 1000 : 0;
    const data = credentialAbi.encodeFunctionData("issueCredential", [
      draftId,
      commitment,
      institutionId,
      schemaId,
      template.version,
      expiresAtSeconds,
    ]);
    const record = await saveIntent(this.service, {
      actor: account._id,
      institution: organization._id,
      kind: "ISSUE",
      idempotencyKey: input.requestId,
      fingerprint: id(
        JSON.stringify([
          template.id,
          recipient.id,
          expiresAt,
          gradeOrScore,
          assessment,
          documentDigest,
        ]),
      ),
      from: wallet.address,
      to: chain.manifest.registries.credential.address,
      data,
      eventTopic: eventTopic(credentialAbi, "CredentialIssued"),
      recipient: recipient._id,
      credentialId: draftId,
      credentialPayload,
    });
    const payload = readPayload(record);
    return {
      ...intentView(record, chain.manifest.chainId),
      preview: {
        title: payload.claims.title,
        institution: organization.name,
        recipient: payload.claims.recipientName,
        commitment: credentialCommitment(payload),
      },
    };
  }

  @Get("mine")
  @Header("Cache-Control", "no-store")
  async mine(@Headers("authorization") auth?: string) {
    const account = await authenticatedAccount(this.jwt, auth);
    if (account.accountType !== "student")
      throw new ForbiddenException("A student account is required.");
    if (!this.service.chain) return { credentials: [] };
    const records = await ChainIntent.find({
      network: this.service.chain.key,
      recipient: account._id,
      kind: "ISSUE",
      state: "CONFIRMED",
    }).sort({ createdAt: -1 });
    const documents = await Certificate.find({
      intent: { $in: records.map((item) => item._id) },
    }).select("intent");
    const ready = new Set(documents.map((item) => item.intent.toString()));
    const organizations = await InstitutionApplication.find({
      _id: { $in: records.map((item) => item.institution) },
    }).select("name");
    const names = new Map(organizations.map((item) => [item.id, item.name]));
    return {
      credentials: records.map((record) => {
        const payload = readPayload(record);
        return {
          id: payload.credentialId,
          title: payload.claims.title,
          institution:
            names.get(record.institution.toString()) ?? "Institution",
          issuedAt: payload.issuedAt,
          expiresAt: payload.expiresAt,
          transactionHash: record.transactionHash,
          documentReady: ready.has(record.id),
        };
      }),
    };
  }

  private async ownedCredential(credentialId: string, auth?: string) {
    const account = await authenticatedAccount(this.jwt, auth);
    if (account.accountType !== "student")
      throw new ForbiddenException("A student account is required.");
    const chain = this.service.configured();
    const record = await ChainIntent.findOne({
      network: chain.key,
      credentialId,
      recipient: account._id,
      kind: "ISSUE",
      state: "CONFIRMED",
    });
    if (!record) throw new NotFoundException("The credential is unavailable.");
    return record;
  }

  @Get("mine/:id")
  @Header("Cache-Control", "no-store")
  async details(
    @Param("id") credentialId: string,
    @Headers("authorization") auth?: string,
  ) {
    const record = await this.ownedCredential(credentialId, auth);
    const payload = readPayload(record);
    const { recipientName, description, skills, gradeOrScore, assessment } =
      payload.claims;
    return {
      recipientName,
      description,
      skills,
      gradeOrScore,
      assessment,
      schemaVersion: payload.schema.version,
      commitment: credentialCommitment(payload),
    };
  }

  @Get("mine/:id/pdf")
  @Header("Cache-Control", "no-store")
  async download(
    @Param("id") credentialId: string,
    @Headers("authorization") auth?: string,
  ) {
    const record = await this.ownedCredential(credentialId, auth);
    const document = await Certificate.findOne({ intent: record._id });
    if (!document)
      throw new NotFoundException("The certificate is unavailable.");
    return new StreamableFile(document.pdf, {
      type: "application/pdf",
      disposition: `attachment; filename="skill-trust-${credentialId}.pdf"`,
    });
  }
}
