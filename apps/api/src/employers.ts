import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Put,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Transform } from "class-transformer";
import {
  IsEmail,
  IsString,
  IsUrl,
  Length,
  MaxLength,
  ValidateIf,
} from "class-validator";
import { model, Schema } from "mongoose";
import { authenticatedAccount } from "./account-access";

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

class EmployerProfileInput {
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  organization!: string;

  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  businessEmail!: string;

  @Transform(trim)
  @IsString()
  @Length(2, 120)
  jobTitle!: string;

  @Transform(trim)
  @ValidateIf((_, value: unknown) => value !== "")
  @IsUrl({
    protocols: ["https", "http"],
    require_protocol: true,
    disallow_auth: true,
  })
  @MaxLength(512)
  website!: string;
}

export const EmployerProfile = model(
  "EmployerProfile",
  new Schema(
    {
      account: {
        type: Schema.Types.ObjectId,
        required: true,
        unique: true,
        immutable: true,
      },
      organization: { type: String, required: true },
      businessEmail: { type: String, required: true },
      jobTitle: { type: String, required: true },
      website: { type: String, default: "" },
    },
    { timestamps: true },
  ),
);

type Profile = InstanceType<typeof EmployerProfile>;
function profileView(record: Profile) {
  return {
    organization: record.organization,
    businessEmail: record.businessEmail,
    jobTitle: record.jobTitle,
    website: record.website,
  };
}

@Controller("employers/me")
export class EmployerProfileController {
  constructor(private readonly jwt: JwtService) {}

  private async employerAccount(authorization?: string) {
    const account = await authenticatedAccount(this.jwt, authorization);
    if (account.accountType !== "employer") {
      throw new ForbiddenException("An employer account is required.");
    }
    return account._id;
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async current(@Headers("authorization") authorization?: string) {
    const account = await this.employerAccount(authorization);
    const profile = await EmployerProfile.findOne({ account });
    return { profile: profile ? profileView(profile) : null };
  }

  @Put()
  @Header("Cache-Control", "no-store")
  async save(
    @Body() input: EmployerProfileInput,
    @Headers("authorization") authorization?: string,
  ) {
    const account = await this.employerAccount(authorization);
    const update = {
      $set: { ...input, businessEmail: input.businessEmail.toLowerCase() },
    };
    try {
      const profile = await EmployerProfile.findOneAndUpdate(
        { account },
        update,
        { upsert: true, returnDocument: "after", runValidators: true },
      );
      return { profile: profileView(profile) };
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      throw new ConflictException(
        "This profile was created in another request. Try saving again.",
      );
    }
  }
}
