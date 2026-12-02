import {
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  Length,
  Min,
  MaxLength,
} from "class-validator";
import { model, Schema, Types } from "mongoose";
import { requireApprovedInstitution } from "./institution-access";

const types = [
  "academic-degree",
  "course-completion",
  "professional-certification",
  "internship-completion",
  "skill-assessment",
  "project-completion",
  "hackathon-participation",
  "professional-achievement",
] as const;
const optionalFields = [
  "expiryDate",
  "gradeOrScore",
  "assessment",
  "documentReference",
] as const;
const trimText = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;
const normalizeSkills = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((skill: unknown) =>
        typeof skill === "string" ? skill.trim() : skill,
      )
    : value;

class TemplateInput {
  @Transform(trimText)
  @IsString()
  @Length(2, 120)
  title!: string;

  @IsIn(types)
  credentialType!: (typeof types)[number];

  @Transform(trimText)
  @IsString()
  @MaxLength(1000)
  description!: string;

  @Transform(normalizeSkills)
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @Length(1, 40, { each: true })
  @ArrayUnique((skill: unknown) =>
    typeof skill === "string" ? skill.toLowerCase() : skill,
  )
  skills!: string[];

  @IsArray()
  @ArrayMaxSize(optionalFields.length)
  @ArrayUnique()
  @IsIn(optionalFields, { each: true })
  optionalFields!: (typeof optionalFields)[number][];
}

class RevisionInput extends TemplateInput {
  @IsInt()
  @Min(1)
  basedOnVersion!: number;
}

export const CredentialTemplate = model(
  "CredentialTemplate",
  new Schema(
    {
      institution: {
        type: Schema.Types.ObjectId,
        required: true,
        immutable: true,
      },
      templateId: {
        type: Schema.Types.ObjectId,
        required: true,
        immutable: true,
      },
      version: { type: Number, required: true, immutable: true },
      title: { type: String, required: true, immutable: true },
      credentialType: {
        type: String,
        enum: types,
        required: true,
        immutable: true,
      },
      description: { type: String, default: "", immutable: true },
      skills: { type: [String], required: true, immutable: true },
      optionalFields: {
        type: [String],
        enum: optionalFields,
        required: true,
        immutable: true,
      },
      createdBy: {
        type: Schema.Types.ObjectId,
        required: true,
        immutable: true,
      },
      approvedAt: Date,
      approvedBy: Schema.Types.ObjectId,
    },
    { timestamps: true },
  ).index({ institution: 1, templateId: 1, version: -1 }, { unique: true }),
);

type Template = InstanceType<typeof CredentialTemplate>;
function templateView(record: Template) {
  return {
    id: record.id,
    templateId: record.templateId.toString(),
    version: record.version,
    title: record.title,
    credentialType: record.credentialType,
    description: record.description,
    skills: record.skills,
    optionalFields: record.optionalFields,
    status: record.approvedAt ? "APPROVED" : "DRAFT",
    chainSync: record.approvedAt ? "PENDING" : "NOT_READY",
    createdAt: record.createdAt.toISOString(),
    approvedAt: record.approvedAt?.toISOString() ?? null,
  };
}

function requireTemplateId(id: string) {
  if (!/^[a-f0-9]{24}$/.test(id))
    throw new NotFoundException("Template not found.");
  return new Types.ObjectId(id);
}

@Controller("institutions/me/templates")
export class CredentialTemplatesController {
  constructor(private readonly jwt: JwtService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(@Headers("authorization") authorization?: string) {
    const { institution } = await requireApprovedInstitution(
      this.jwt,
      authorization,
    );
    const records = await CredentialTemplate.aggregate<Template>([
      { $match: { institution } },
      { $sort: { templateId: 1, version: -1 } },
      { $group: { _id: "$templateId", latest: { $first: "$$ROOT" } } },
      { $replaceWith: "$latest" },
      { $sort: { createdAt: -1, _id: -1 } },
    ]);
    return {
      templates: records.map((record) =>
        templateView(CredentialTemplate.hydrate(record)),
      ),
    };
  }

  @Get(":templateId/versions")
  @Header("Cache-Control", "no-store")
  async history(
    @Param("templateId") templateId: string,
    @Headers("authorization") authorization?: string,
  ) {
    const { institution } = await requireApprovedInstitution(
      this.jwt,
      authorization,
    );
    const versions = await CredentialTemplate.find({
      institution,
      templateId: requireTemplateId(templateId),
    }).sort({ version: -1 });
    if (!versions.length) throw new NotFoundException("Template not found.");
    return { versions: versions.map(templateView) };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Body() input: TemplateInput,
    @Headers("authorization") authorization?: string,
  ) {
    const { institution, account } = await requireApprovedInstitution(
      this.jwt,
      authorization,
    );
    const record = await CredentialTemplate.create({
      ...input,
      institution,
      templateId: new Types.ObjectId(),
      version: 1,
      createdBy: account._id,
    });
    return { template: templateView(record) };
  }

  @Post(":templateId/versions")
  @Header("Cache-Control", "no-store")
  async revise(
    @Param("templateId") id: string,
    @Body() input: RevisionInput,
    @Headers("authorization") authorization?: string,
  ) {
    const { institution, account } = await requireApprovedInstitution(
      this.jwt,
      authorization,
    );
    const templateId = requireTemplateId(id);
    const { basedOnVersion, ...definition } = input;
    const latest = await CredentialTemplate.findOne({ institution, templateId })
      .sort({ version: -1 })
      .select("version");
    if (!latest) throw new NotFoundException("Template not found.");
    if (latest.version !== basedOnVersion)
      throw new ConflictException(
        "A newer version exists. Reload before revising.",
      );
    try {
      const record = await CredentialTemplate.create({
        ...definition,
        institution,
        templateId,
        version: latest.version + 1,
        createdBy: account._id,
      });
      return { template: templateView(record) };
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      throw new ConflictException(
        "A newer version exists. Reload before revising.",
      );
    }
  }

  @Post(":templateId/versions/:version/approve")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async approve(
    @Param("templateId") id: string,
    @Param("version") value: string,
    @Headers("authorization") authorization?: string,
  ) {
    const { institution, account } = await requireApprovedInstitution(
      this.jwt,
      authorization,
    );
    const version = Number(value);
    if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(version))
      throw new NotFoundException("Template version not found.");
    const filter = { institution, templateId: requireTemplateId(id), version };
    const record =
      (await CredentialTemplate.findOneAndUpdate(
        { ...filter, approvedAt: { $exists: false } },
        { $set: { approvedAt: new Date(), approvedBy: account._id } },
        { returnDocument: "after", runValidators: true },
      )) ?? (await CredentialTemplate.findOne(filter));
    if (!record) throw new NotFoundException("Template version not found.");
    return { template: templateView(record) };
  }
}
