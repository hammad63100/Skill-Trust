import { ForbiddenException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { authenticatedAccount } from "./account-access";
import { InstitutionApplication } from "./institutions";

export async function requireApprovedInstitution(
  jwt: JwtService,
  authorization?: string,
) {
  const account = await authenticatedAccount(jwt, authorization);
  if (account.accountType !== "institution") {
    throw new ForbiddenException(
      "An institution applicant account is required.",
    );
  }
  const institution = await InstitutionApplication.findOne({
    applicant: account._id,
    status: "APPROVED",
  }).select("_id");
  if (!institution) {
    throw new ForbiddenException("Institution approval is required.");
  }
  return { institution: institution._id, account };
}
