import { UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Account } from "./accounts";

export const jwtScope = { issuer: "skill-trust", audience: "skill-trust-web" };

export async function authenticatedAccount(
  jwt: JwtService,
  authorization?: string,
) {
  const match = /^Bearer (\S+)$/.exec(authorization ?? "");
  if (!match) throw new UnauthorizedException("Sign in to continue.");

  let subject: unknown;
  try {
    const claims = await jwt.verifyAsync(match[1], {
      ...jwtScope,
      algorithms: ["HS256"],
    });
    subject = claims.sub;
  } catch {
    throw new UnauthorizedException("Your session expired. Sign in again.");
  }
  if (typeof subject !== "string" || !/^[0-9a-f]{24}$/i.test(subject)) {
    throw new UnauthorizedException();
  }
  const account = await Account.findOne({
    _id: subject,
    emailVerified: true,
    suspended: false,
  }).select("name email accountType");
  if (!account) throw new UnauthorizedException();
  return account;
}
