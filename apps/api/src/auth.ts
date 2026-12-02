import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Algorithm, hash, verify } from "@node-rs/argon2";
import { createHash, randomBytes } from "node:crypto";
import { createTransport } from "nodemailer";
import {
  Account,
  LoginInput,
  RegistrationInput,
  VerificationInput,
} from "./accounts";
import { CONFIG, type AppConfig } from "./config";

const tokenHash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const passwordOptions = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};
const jwtScope = { issuer: "skillchain", audience: "skillchain-web" };
const invalidLogin = () =>
  new UnauthorizedException("Email or password is incorrect.");

@Controller("auth")
export class AuthController {
  private readonly mail;
  private readonly unavailablePassword = hash(randomBytes(32), passwordOptions);

  constructor(
    private readonly jwt: JwtService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {
    this.mail = createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpPort === 465,
      connectionTimeout: 5000,
      socketTimeout: 10000,
    });
  }

  @Post("register")
  @HttpCode(202)
  async register(@Body() input: RegistrationInput) {
    const email = input.email.toLowerCase();
    const passwordHash = await hash(input.password, passwordOptions);
    let account = await Account.findOne({ email });
    if (!account) {
      try {
        account = await Account.create({
          email,
          name: input.name.trim(),
          passwordHash,
          accountType: input.accountType,
        });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
        account = await Account.findOne({ email });
      }
    }
    if (
      account &&
      !account.emailVerified &&
      !account.suspended &&
      (await verify(account.passwordHash, input.password))
    ) {
      const token = randomBytes(32).toString("hex");
      const saved = await Account.updateOne(
        { _id: account.id, emailVerified: false, suspended: false },
        {
          verificationHash: tokenHash(token),
          verificationExpires: new Date(Date.now() + 60 * 60_000),
        },
      );
      if (saved.modifiedCount) {
        const url = `${this.config.origin}/verify-email#token=${token}`;
        try {
          await this.mail.sendMail({
            from: this.config.smtpFrom,
            to: email,
            subject: "Verify your SkillChain email",
            text: `Open this link within one hour to verify your email: ${url}`,
          });
        } catch {
          throw new ServiceUnavailableException(
            "Email delivery is unavailable. Try submitting the form again.",
          );
        }
      }
    }
    return {
      message:
        "If verification is available for this account, an email will arrive shortly.",
    };
  }

  @Post("verify-email")
  @HttpCode(204)
  async verifyEmail(@Body() input: VerificationInput) {
    const result = await Account.updateOne(
      {
        verificationHash: tokenHash(input.token),
        verificationExpires: { $gt: new Date() },
        emailVerified: false,
        suspended: false,
      },
      {
        $set: { emailVerified: true },
        $unset: { verificationHash: "", verificationExpires: "" },
      },
    );
    if (!result.modifiedCount)
      throw new BadRequestException(
        "This verification link is invalid or expired.",
      );
  }

  @Post("login")
  @Header("Cache-Control", "no-store")
  @HttpCode(200)
  async login(@Body() input: LoginInput) {
    const account = await Account.findOne({ email: input.email.toLowerCase() });
    const valid = await verify(
      account?.passwordHash ?? (await this.unavailablePassword),
      input.password,
    );
    if (!valid || !account || account.suspended) throw invalidLogin();
    if (!account.emailVerified)
      throw new ForbiddenException("Verify your email before signing in.");
    const accessToken = await this.jwt.signAsync(
      { sub: account.id },
      { ...jwtScope, algorithm: "HS256", expiresIn: "15m" },
    );
    return { accessToken };
  }

  @Get("me")
  @Header("Cache-Control", "no-store")
  async me(@Headers("authorization") authorization?: string) {
    const match = /^Bearer (\S+)$/.exec(authorization ?? "");
    if (!match) throw new UnauthorizedException("Sign in to continue.");
    let subject: unknown;
    try {
      const claims = await this.jwt.verifyAsync(match[1], {
        ...jwtScope,
        algorithms: ["HS256"],
      });
      subject = claims.sub;
    } catch {
      throw new UnauthorizedException("Your session expired. Sign in again.");
    }
    if (typeof subject !== "string" || !/^[0-9a-f]{24}$/i.test(subject))
      throw new UnauthorizedException();
    const account = await Account.findOne({
      _id: subject,
      emailVerified: true,
      suspended: false,
    });
    if (!account) throw new UnauthorizedException();
    return {
      name: account.name,
      email: account.email,
      accountType: account.accountType,
    };
  }
}
