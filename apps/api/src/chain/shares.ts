import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  Matches,
  Max,
  Min,
} from "class-validator";
import { createHash, randomBytes } from "node:crypto";
import { model, Schema, type Types } from "mongoose";
import { authenticatedAccount } from "../account-access";
import { readPayload } from "./credentials";
import { ChainIntent } from "./records";
import { ChainService } from "./service";
import { credentialId, VerificationService } from "./verification";

const scopes = [
  "recipientName",
  "skills",
  "gradeOrScore",
  "assessment",
] as const;
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const digest = (raw: string) => createHash("sha256").update(raw).digest("hex");

export const CredentialShare = model(
  "CredentialShare",
  new Schema(
    {
      network: { type: String, required: true },
      owner: { type: Schema.Types.ObjectId, required: true },
      credentialId: { type: String, required: true },
      tokenHash: { type: String, required: true, unique: true },
      fields: { type: [String], enum: scopes, required: true },
      expiresAt: { type: Date, required: true, expires: 0 },
      revokedAt: Date,
    },
    { timestamps: true },
  ).index({ owner: 1, credentialId: 1 }),
);

class CreateShareInput {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @ArrayMaxSize(scopes.length)
  @IsIn(scopes, { each: true })
  fields!: (typeof scopes)[number][];
  @IsInt()
  @Min(1)
  @Max(168)
  hours!: number;
}

class ShareTokenInput {
  @Matches(tokenFormat)
  token!: string;
}

@Injectable()
export class SharingService {
  constructor(private readonly chain: ChainService) {}

  async activeToken(token: string) {
    if (!tokenFormat.test(token))
      throw new NotFoundException("This sharing link is unavailable.");
    const share = await CredentialShare.findOne({
      network: this.chain.configured().key,
      tokenHash: digest(token),
      expiresAt: { $gt: new Date() },
      revokedAt: { $exists: false },
    });
    if (!share)
      throw new NotFoundException("This sharing link is unavailable.");
    return share;
  }

  async disclosed(shareId: Types.ObjectId, target: string) {
    const network = this.chain.configured().key;
    const share = await CredentialShare.findOne({
      _id: shareId,
      network,
      credentialId: target,
      revokedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    });
    const issue =
      share &&
      (await ChainIntent.findOne({
        network,
        credentialId: target,
        recipient: share.owner,
        kind: "ISSUE",
        state: "CONFIRMED",
      }));
    if (!share || !issue) return {};
    const claims = readPayload(issue).claims;
    return Object.fromEntries(
      share.fields.map((field) => [field, claims[field]]),
    );
  }
}

@Controller("credential-shares")
export class CredentialSharesController {
  constructor(
    private readonly jwt: JwtService,
    private readonly chain: ChainService,
    private readonly sharing: SharingService,
    private readonly verification: VerificationService,
  ) {}

  private async owned(id: string, auth?: string) {
    const account = await authenticatedAccount(this.jwt, auth);
    const network = this.chain.configured().key;
    const target = credentialId(id);
    const record = await ChainIntent.exists({
      network,
      credentialId: target,
      recipient: account._id,
      kind: "ISSUE",
      state: "CONFIRMED",
    });
    if (!record) throw new NotFoundException("This credential is unavailable.");
    return { owner: account._id, network, credentialId: target };
  }

  @Post(":id/create")
  @Header("Cache-Control", "no-store")
  async create(
    @Param("id") id: string,
    @Body() input: CreateShareInput,
    @Headers("authorization") auth?: string,
  ) {
    const owner = await this.owned(id, auth);
    const token = randomBytes(32).toString("base64url");
    const record = await CredentialShare.create({
      ...owner,
      tokenHash: digest(token),
      fields: input.fields,
      expiresAt: new Date(Date.now() + input.hours * 3600_000),
    });
    return {
      token,
      share: {
        id: record.id,
        fields: record.fields,
        expiresAt: record.expiresAt.toISOString(),
      },
    };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async list(@Param("id") id: string, @Headers("authorization") auth?: string) {
    const shares = await CredentialShare.find({
      ...(await this.owned(id, auth)),
      expiresAt: { $gt: new Date() },
      revokedAt: { $exists: false },
    })
      .sort({ createdAt: -1 })
      .limit(50);
    return {
      shares: shares.map((record) => ({
        id: record.id,
        fields: record.fields,
        expiresAt: record.expiresAt.toISOString(),
      })),
    };
  }

  @Delete(":id/:shareId")
  @HttpCode(204)
  async revoke(
    @Param("id") id: string,
    @Param("shareId") shareId: string,
    @Headers("authorization") auth?: string,
  ) {
    const owner = await this.owned(id, auth);
    if (!/^[0-9a-f]{24}$/.test(shareId))
      throw new NotFoundException("Sharing link not found.");
    const result = await CredentialShare.updateOne(
      { ...owner, _id: shareId, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
    );
    if (!result.matchedCount)
      throw new NotFoundException("Sharing link not found.");
  }

  @Post("resolve")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @Header("Referrer-Policy", "no-referrer")
  async resolve(@Body() input: ShareTokenInput) {
    const share = await this.sharing.activeToken(input.token);
    const result = await this.verification.evaluate(share.credentialId);
    const details =
      result.status === "VALID"
        ? await this.sharing.disclosed(share._id, share.credentialId)
        : {};
    if (
      !(await CredentialShare.exists({
        _id: share._id,
        expiresAt: { $gt: new Date() },
        revokedAt: { $exists: false },
      }))
    ) {
      throw new NotFoundException("This sharing link is unavailable.");
    }
    return { result, details, expiresAt: share.expiresAt.toISOString() };
  }
}
