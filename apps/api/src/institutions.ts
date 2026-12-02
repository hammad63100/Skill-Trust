import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Transform } from "class-transformer";
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  MaxLength,
  Matches,
} from "class-validator";
import { model, Schema } from "mongoose";
import { authenticatedAccount } from "./account-access";

const institutionTypes = [
  "university",
  "academy",
  "training-provider",
  "other",
] as const;
const trimText = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;
const statuses = [
  "PENDING",
  "UNDER_REVIEW",
  "APPROVED",
  "REJECTED",
  "SUSPENDED",
] as const;
const reviewTransitions = {
  UNDER_REVIEW: ["PENDING"],
  APPROVED: ["UNDER_REVIEW"],
  REJECTED: ["UNDER_REVIEW"],
  SUSPENDED: ["APPROVED"],
} as const;
const reviewStatuses = Object.keys(reviewTransitions);

class ReviewListQuery {
  @IsIn(statuses)
  @IsOptional()
  status?: (typeof statuses)[number];

  @Matches(/^[a-f0-9]{24}$/)
  @IsOptional()
  before?: string;
}

class DirectoryQuery {
  @Matches(/^[a-f0-9]{24}$/)
  @IsOptional()
  before?: string;
}

class ReviewInput {
  @IsIn(reviewStatuses)
  status!: keyof typeof reviewTransitions;

  @Transform(trimText)
  @IsString()
  @Length(5, 500)
  reason!: string;
}

const reviewEvent = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, required: true },
    from: { type: String, enum: statuses, required: true },
    to: { type: String, enum: statuses, required: true },
    reason: { type: String, required: true },
    at: { type: Date, required: true },
  },
  { _id: false },
);

class InstitutionInput {
  @Transform(trimText)
  @IsString()
  @Length(2, 120)
  name!: string;

  @Transform(trimText)
  @IsEmail()
  @MaxLength(254)
  officialEmail!: string;

  @Transform(trimText)
  @IsUrl({
    protocols: ["https", "http"],
    require_protocol: true,
    disallow_auth: true,
  })
  @MaxLength(512)
  website!: string;

  @Transform(trimText)
  @IsString()
  @Length(2, 100)
  country!: string;

  @IsIn(institutionTypes)
  institutionType!: (typeof institutionTypes)[number];

  @Transform(trimText)
  @IsString()
  @Length(2, 120)
  representative!: string;

  @Transform(trimText)
  @IsString()
  @Length(10, 2000)
  accreditation!: string;
}

export const InstitutionApplication = model(
  "InstitutionApplication",
  new Schema(
    {
      applicant: { type: Schema.Types.ObjectId, required: true, unique: true },
      name: { type: String, required: true },
      officialEmail: { type: String, required: true },
      website: { type: String, required: true },
      country: { type: String, required: true },
      institutionType: { type: String, required: true, enum: institutionTypes },
      representative: { type: String, required: true },
      accreditation: { type: String, required: true },
      status: {
        type: String,
        enum: statuses,
        required: true,
        default: "PENDING",
      },
      reviewHistory: { type: [reviewEvent], default: [] },
    },
    { timestamps: true },
  ).index({ status: 1, _id: -1 }),
);

type Application = InstanceType<typeof InstitutionApplication>;

function applicationSummary(application: Application) {
  const lastReview = application.reviewHistory.at(-1);
  return {
    name: application.name,
    status: application.status,
    submittedAt: application.createdAt.toISOString(),
    ...((application.status === "REJECTED" ||
      application.status === "SUSPENDED") &&
    lastReview
      ? { decisionReason: lastReview.reason }
      : {}),
  };
}

function reviewDetails(application: Application) {
  return {
    ...applicationSummary(application),
    id: application.id,
    officialEmail: application.officialEmail,
    website: application.website,
    country: application.country,
    institutionType: application.institutionType,
    representative: application.representative,
    accreditation: application.accreditation,
    history: application.reviewHistory.map((event) => ({
      from: event.from,
      to: event.to,
      reason: event.reason,
      at: event.at.toISOString(),
      actor: event.actor.toString(),
    })),
  };
}

@Controller("admin/applications")
export class ApplicationReviewController {
  constructor(private readonly jwt: JwtService) {}

  private async administrator(authorization?: string) {
    const account = await authenticatedAccount(this.jwt, authorization);
    if (account.accountType !== "platform_admin")
      throw new ForbiddenException(
        "Platform administrator access is required.",
      );
    return account;
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Query() query: ReviewListQuery,
    @Headers("authorization") authorization?: string,
  ) {
    await this.administrator(authorization);
    const records = await InstitutionApplication.find({
      ...(query.status ? { status: query.status } : {}),
      ...(query.before ? { _id: { $lt: query.before } } : {}),
    })
      .sort({ _id: -1 })
      .limit(21);
    return {
      applications: records.slice(0, 20).map(reviewDetails),
      nextCursor: records.length > 20 ? records[19].id : null,
    };
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  async review(
    @Param("id") id: string,
    @Body() input: ReviewInput,
    @Headers("authorization") authorization?: string,
  ) {
    const actor = await this.administrator(authorization);
    if (!/^[a-f0-9]{24}$/.test(id))
      throw new NotFoundException("Application not found.");
    const [from] = reviewTransitions[input.status];
    const application = await InstitutionApplication.findOneAndUpdate(
      { _id: id, status: from },
      {
        $set: { status: input.status },
        $push: {
          reviewHistory: {
            actor: actor._id,
            from,
            to: input.status,
            reason: input.reason,
            at: new Date(),
          },
        },
      },
      { returnDocument: "after", runValidators: true },
    );
    if (application) return { application: reviewDetails(application) };
    if (!(await InstitutionApplication.exists({ _id: id })))
      throw new NotFoundException("Application not found.");
    throw new ConflictException(
      "The application status changed. Reload the queue before trying again.",
    );
  }
}

@Controller("institutions")
export class InstitutionsController {
  constructor(private readonly jwt: JwtService) {}

  @Get("directory")
  @Header("Cache-Control", "no-store")
  async directory(@Query() query: DirectoryQuery) {
    const records = await InstitutionApplication.find({
      status: "APPROVED",
      ...(query.before ? { _id: { $lt: query.before } } : {}),
    })
      .sort({ _id: -1 })
      .limit(21)
      .select("name website country institutionType");
    return {
      institutions: records.slice(0, 20).map((record) => ({
        id: record.id,
        name: record.name,
        website: record.website,
        country: record.country,
        institutionType: record.institutionType,
      })),
      nextCursor: records.length > 20 ? records[19].id : null,
    };
  }

  private async applicantId(authorization?: string) {
    const account = await authenticatedAccount(this.jwt, authorization);
    if (account.accountType !== "institution") {
      throw new ForbiddenException(
        "An institution applicant account is required.",
      );
    }
    return account._id;
  }

  @Get("application/me")
  @Header("Cache-Control", "no-store")
  async current(@Headers("authorization") authorization?: string) {
    const applicant = await this.applicantId(authorization);
    const application = await InstitutionApplication.findOne({ applicant });
    return {
      application: application ? applicationSummary(application) : null,
    };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async submit(
    @Body() input: InstitutionInput,
    @Headers("authorization") authorization?: string,
  ) {
    const applicant = await this.applicantId(authorization);
    try {
      const application = await InstitutionApplication.create({
        ...input,
        officialEmail: input.officialEmail.toLowerCase(),
        applicant,
      });
      return { application: applicationSummary(application) };
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      throw new ConflictException(
        "You already submitted an institution application.",
      );
    }
  }
}
