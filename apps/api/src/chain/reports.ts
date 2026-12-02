import {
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
import { IsOptional, Matches } from "class-validator";
import { model, Schema } from "mongoose";
import PDFDocument from "pdfkit";
import { authenticatedAccount } from "../account-access";
import { SharingService } from "./shares";
import {
  credentialId,
  VerificationService,
  type VerificationResult,
} from "./verification";

export const VerificationReport = model(
  "VerificationReport",
  new Schema(
    {
      owner: { type: Schema.Types.ObjectId, required: true },
      snapshot: { type: Schema.Types.Mixed, required: true },
      share: Schema.Types.ObjectId,
      expiresAt: { type: Date, required: true, expires: 0 },
    },
    { timestamps: true },
  ).index({ owner: 1, createdAt: -1 }),
);

class ReportInput {
  @Matches(/^0x[0-9a-f]{64}$/i)
  credentialId!: string;
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  consentToken?: string;
}

function pdf(snapshot: VerificationResult, details: Record<string, unknown>) {
  const doc = new PDFDocument({ margin: 52, size: "A4" });
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.once("error", reject);
    doc.once("end", () => resolve(Buffer.concat(chunks)));
    doc.fontSize(22).text("Skill Trust verification report").moveDown();
    doc.fontSize(12).text(`Result at time of check: ${snapshot.status}`);
    doc.text(`Checked at (UTC): ${snapshot.checkedAt}`);
    doc.text(`Network: ${snapshot.network} (${snapshot.chainId})`);
    doc.moveDown().text(`Credential ID: ${snapshot.credentialId}`);
    if (snapshot.title) doc.text(`Credential: ${snapshot.title}`);
    if (snapshot.institution) doc.text(`Institution: ${snapshot.institution}`);
    if (snapshot.issuedAt) doc.text(`Issued: ${snapshot.issuedAt}`);
    if (snapshot.expiresAt) doc.text(`Expires: ${snapshot.expiresAt}`);
    if (snapshot.transactionHash)
      doc.text(`Issuance transaction: ${snapshot.transactionHash}`);
    if (snapshot.institutionActive === false)
      doc.text("The institution is currently suspended.");
    const labels: Record<string, string> = {
      recipientName: "Recipient",
      skills: "Skills",
      gradeOrScore: "Grade or score",
      assessment: "Assessment",
    };
    const disclosed = Object.entries(details).filter(
      ([key, value]) => labels[key] && value != null,
    );
    if (disclosed.length) {
      doc.moveDown().text("Details shared by the credential holder:");
      for (const [key, value] of disclosed)
        doc.text(
          `${labels[key]}: ${Array.isArray(value) ? value.join(", ") : String(value)}`,
        );
    }
    doc
      .moveDown()
      .text(
        "This report records a past check. Verify the credential again before relying on its current status.",
      );
    doc.end();
  });
}

@Controller("employers/me/reports")
export class EmployerReportsController {
  constructor(
    private readonly jwt: JwtService,
    private readonly verification: VerificationService,
    private readonly sharing: SharingService,
  ) {}

  private async owner(auth?: string) {
    const account = await authenticatedAccount(this.jwt, auth);
    if (account.accountType !== "employer")
      throw new ForbiddenException("An employer account is required.");
    return account._id;
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Body() input: ReportInput,
    @Headers("authorization") auth?: string,
  ) {
    const owner = await this.owner(auth);
    const target = credentialId(input.credentialId);
    const share = input.consentToken
      ? await this.sharing.activeToken(input.consentToken)
      : undefined;
    if (share && share.credentialId !== target)
      throw new NotFoundException(
        "The link does not apply to this credential.",
      );
    const snapshot = await this.verification.evaluate(target);
    const record = await VerificationReport.create({
      owner,
      snapshot,
      share: share?._id,
      expiresAt: new Date(Date.now() + 30 * 86400_000),
    });
    return { id: record.id, snapshot };
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(@Headers("authorization") auth?: string) {
    const owner = await this.owner(auth);
    const reports = await VerificationReport.find({
      owner,
      expiresAt: { $gt: new Date() },
    })
      .sort({ createdAt: -1 })
      .limit(50);
    return {
      reports: reports.map((record) => ({
        id: record.id,
        snapshot: record.snapshot as VerificationResult,
      })),
    };
  }

  @Get(":id/pdf")
  @Header("Cache-Control", "no-store")
  async download(
    @Param("id") id: string,
    @Headers("authorization") auth?: string,
  ) {
    const owner = await this.owner(auth);
    if (!/^[0-9a-f]{24}$/.test(id))
      throw new NotFoundException("Report not found.");
    const record = await VerificationReport.findOne({
      _id: id,
      owner,
      expiresAt: { $gt: new Date() },
    });
    if (!record) throw new NotFoundException("Report not found.");
    const snapshot = record.snapshot as VerificationResult;
    let details = {};
    if (record.share && snapshot.status === "VALID") {
      // Consent must still be active and the credential must still verify before private text is rendered.
      const live = await this.verification
        .evaluate(snapshot.credentialId)
        .catch(() => undefined);
      if (live?.status === "VALID")
        details = await this.sharing.disclosed(
          record.share,
          snapshot.credentialId,
        );
    }
    return new StreamableFile(await pdf(snapshot, details), {
      type: "application/pdf",
      disposition: `attachment; filename="skill-trust-report-${id}.pdf"`,
    });
  }
}
