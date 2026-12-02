import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Transform } from "class-transformer";
import {
  ArrayNotEmpty,
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsIn,
  MaxLength,
} from "class-validator";
import { model, Schema } from "mongoose";
import { authenticatedAccount } from "./account-access";
import { InstitutionApplication } from "./institutions";

const permissions = ["ISSUE_CREDENTIAL", "REVOKE_CREDENTIAL"] as const;
type Permission = (typeof permissions)[number];
const states = ["INVITED", "ACCEPTED", "REMOVED"] as const;
const sevenDays = 7 * 24 * 60 * 60 * 1000;

class IssuerPermissionsInput {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(permissions.length)
  @ArrayUnique()
  @IsIn(permissions, { each: true })
  permissions!: Permission[];
}

class InviteIssuerInput extends IssuerPermissionsInput {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export const IssuerMembership = model(
  "IssuerMembership",
  new Schema(
    {
      institution: {
        type: Schema.Types.ObjectId,
        ref: "InstitutionApplication",
        required: true,
      },
      email: { type: String, required: true, index: true },
      member: { type: Schema.Types.ObjectId, ref: "Account" },
      permissions: { type: [String], enum: permissions, required: true },
      state: { type: String, enum: states, required: true },
      expiresAt: { type: Date, required: true },
    },
    { timestamps: true },
  ).index({ institution: 1, email: 1 }, { unique: true }),
);

type Membership = InstanceType<typeof IssuerMembership>;

function membershipView(record: Membership, institutionApproved: boolean) {
  const expired = record.state === "INVITED" && record.expiresAt <= new Date();
  return {
    id: record.id,
    email: record.email,
    permissions: record.permissions,
    state: expired ? "EXPIRED" : record.state,
    expiresAt: record.expiresAt.toISOString(),
    chainSync:
      record.state === "ACCEPTED" && institutionApproved
        ? "PENDING"
        : "NOT_READY",
  };
}

function checkId(id: string) {
  if (!/^[a-f0-9]{24}$/.test(id))
    throw new NotFoundException("Issuer membership not found.");
}

@Controller("institutions/me/issuers")
export class IssuerManagementController {
  constructor(private readonly jwt: JwtService) {}

  private async approvedInstitution(authorization?: string) {
    const account = await authenticatedAccount(this.jwt, authorization);
    if (account.accountType !== "institution")
      throw new ForbiddenException(
        "An institution applicant account is required.",
      );
    const institution = await InstitutionApplication.findOne({
      applicant: account._id,
      status: "APPROVED",
    }).select("_id");
    if (!institution)
      throw new ForbiddenException(
        "Institution approval is required to manage issuers.",
      );
    return { institution: institution._id, account };
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(@Headers("authorization") authorization?: string) {
    const { institution } = await this.approvedInstitution(authorization);
    const records = await IssuerMembership.find({ institution }).sort({
      email: 1,
    });
    return { issuers: records.map((record) => membershipView(record, true)) };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async invite(
    @Body() input: InviteIssuerInput,
    @Headers("authorization") authorization?: string,
  ) {
    const { institution, account } =
      await this.approvedInstitution(authorization);
    if (input.email === account.email)
      throw new ConflictException(
        "Use a different verified account for the issuer.",
      );
    const now = new Date();
    try {
      const record = await IssuerMembership.findOneAndUpdate(
        {
          institution,
          email: input.email,
          $or: [
            { state: "REMOVED" },
            { state: "INVITED", expiresAt: { $lte: now } },
          ],
        },
        {
          $set: {
            state: "INVITED",
            permissions: input.permissions,
            expiresAt: new Date(now.getTime() + sevenDays),
          },
          $unset: { member: "" },
        },
        { upsert: true, returnDocument: "after", runValidators: true },
      );
      return { issuer: membershipView(record, true) };
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      throw new ConflictException(
        "This email already has an invitation or issuer membership.",
      );
    }
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  async change(
    @Param("id") id: string,
    @Body() input: IssuerPermissionsInput,
    @Headers("authorization") authorization?: string,
  ) {
    const { institution } = await this.approvedInstitution(authorization);
    checkId(id);
    const record = await IssuerMembership.findOneAndUpdate(
      {
        _id: id,
        institution,
        $or: [
          { state: "ACCEPTED" },
          { state: "INVITED", expiresAt: { $gt: new Date() } },
        ],
      },
      { $set: { permissions: input.permissions } },
      { returnDocument: "after", runValidators: true },
    );
    if (!record)
      throw new NotFoundException("Active issuer membership not found.");
    return { issuer: membershipView(record, true) };
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(
    @Param("id") id: string,
    @Headers("authorization") authorization?: string,
  ) {
    const { institution } = await this.approvedInstitution(authorization);
    checkId(id);
    const result = await IssuerMembership.updateOne(
      { _id: id, institution },
      { $set: { state: "REMOVED" }, $unset: { member: "" } },
    );
    if (!result.matchedCount)
      throw new NotFoundException("Issuer membership not found.");
  }
}

@Controller("users/me/issuer-memberships")
export class IssuerMembershipController {
  constructor(private readonly jwt: JwtService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(@Headers("authorization") authorization?: string) {
    const account = await authenticatedAccount(this.jwt, authorization);
    if (account.accountType === "platform_admin") {
      throw new ForbiddenException(
        "Use a separate account to join an issuer workspace.",
      );
    }
    const records = await IssuerMembership.find({
      email: account.email,
      $or: [
        { state: "INVITED", expiresAt: { $gt: new Date() } },
        { state: "ACCEPTED", member: account._id },
      ],
    }).sort({ createdAt: -1 });
    const institutions = await InstitutionApplication.find({
      _id: { $in: records.map((record) => record.institution) },
    }).select("name status");
    const byId = new Map(
      institutions.map((institution) => [institution.id, institution]),
    );
    return {
      memberships: records.flatMap((record) => {
        const institution = byId.get(record.institution.toString());
        if (!institution) return [];
        const institutionApproved = institution.status === "APPROVED";
        return [
          {
            ...membershipView(record, institutionApproved),
            institution: institution.name,
            institutionApproved,
          },
        ];
      }),
    };
  }

  @Post(":id/accept")
  @HttpCode(204)
  async accept(
    @Param("id") id: string,
    @Headers("authorization") authorization?: string,
  ) {
    const account = await authenticatedAccount(this.jwt, authorization);
    if (account.accountType === "platform_admin") {
      throw new ForbiddenException(
        "Use a separate account to join an issuer workspace.",
      );
    }
    checkId(id);
    const filter = {
      _id: id,
      email: account.email,
      state: "INVITED" as const,
      expiresAt: { $gt: new Date() },
    };
    const invitation = await IssuerMembership.findOne(filter).select(
      "institution expiresAt",
    );
    if (!invitation)
      throw new NotFoundException("Active issuer invitation not found.");
    if (
      !(await InstitutionApplication.exists({
        _id: invitation.institution,
        status: "APPROVED",
      }))
    ) {
      throw new ForbiddenException(
        "This institution is currently unable to onboard issuers.",
      );
    }
    const result = await IssuerMembership.updateOne(
      {
        ...filter,
        expiresAt: { $eq: invitation.expiresAt, $gt: new Date() },
        institution: invitation.institution,
      },
      { $set: { state: "ACCEPTED", member: account._id } },
    );
    if (!result.matchedCount)
      throw new ConflictException(
        "The invitation changed. Refresh and try again.",
      );
  }
}
