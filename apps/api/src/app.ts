import "reflect-metadata";
import { randomUUID } from "node:crypto";
import {
  ArgumentsHost,
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  HttpException,
  Module,
  ServiceUnavailableException,
  ValidationPipe,
} from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import type { Response } from "express";
import { connect, connection, type ConnectOptions } from "mongoose";
import { Account } from "./accounts";
import { AuthController } from "./auth";
import { CONFIG, type AppConfig } from "./config";
import { ChainCredentialsController } from "./chain/credentials";
import { GovernanceController } from "./chain/governance";
import {
  Certificate,
  ChainCheckpoint,
  ChainIntent,
  ChainReference,
  WalletChallenge,
  WalletLink,
} from "./chain/records";
import { ChainService } from "./chain/service";
import { ChainTransactionsController } from "./chain/transactions";
import { ChainWalletController } from "./chain/wallet";
import { ChainWorker } from "./chain/worker";
import { EmployerReportsController, VerificationReport } from "./chain/reports";
import { RevocationController } from "./chain/revocation";
import {
  CredentialShare,
  CredentialSharesController,
  SharingService,
} from "./chain/shares";
import {
  PublicVerificationController,
  VerificationService,
} from "./chain/verification";
import {
  observeHttp,
  OperationalEvent,
  OperationsController,
} from "./operations";
import { EmployerProfile, EmployerProfileController } from "./employers";
import {
  ApplicationReviewController,
  InstitutionApplication,
  InstitutionsController,
} from "./institutions";
import {
  IssuerManagementController,
  IssuerMembership,
  IssuerMembershipController,
} from "./issuers";
import { CredentialTemplate, CredentialTemplatesController } from "./templates";

@Controller("health")
class HealthController {
  @Get()
  health() {
    if (connection.readyState !== 1)
      throw new ServiceUnavailableException("The database is unavailable.");
    return { status: "ok" };
  }
}

@Catch()
class ApiErrors implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const status =
      exception instanceof HttpException ? exception.getStatus() : 500;
    const requestId = randomUUID();
    const body =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    const message =
      typeof body === "object" && body && "message" in body
        ? body.message
        : body;
    const codes: Record<number, string> = {
      400: "VALIDATION_ERROR",
      401: "UNAUTHORIZED",
      403: "FORBIDDEN",
      404: "NOT_FOUND",
      409: "CONFLICT",
      429: "RATE_LIMIT_EXCEEDED",
      503: "SERVICE_UNAVAILABLE",
    };
    if (status === 500)
      console.error(JSON.stringify({ requestId, event: "request_failed" }));
    response.status(status).json({
      error: {
        code: codes[status] ?? "INTERNAL_ERROR",
        message:
          typeof message === "string"
            ? message
            : status >= 500
              ? "The request could not be completed."
              : "Check the submitted fields.",
        requestId,
        details: Array.isArray(message) ? message : [],
      },
    });
  }
}

export async function createApp(
  config: AppConfig,
  databaseOptions?: ConnectOptions,
) {
  @Module({
    imports: [
      JwtModule.register({ secret: config.jwtKey }),
      ThrottlerModule.forRoot([{ ttl: 60_000, limit: 20 }]),
    ],
    controllers: [
      AuthController,
      HealthController,
      InstitutionsController,
      ApplicationReviewController,
      IssuerManagementController,
      IssuerMembershipController,
      CredentialTemplatesController,
      EmployerProfileController,
      ChainCredentialsController,
      GovernanceController,
      ChainTransactionsController,
      ChainWalletController,
      PublicVerificationController,
      CredentialSharesController,
      RevocationController,
      EmployerReportsController,
      OperationsController,
    ],
    providers: [
      { provide: CONFIG, useValue: config },
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      ChainService,
      ChainWorker,
      VerificationService,
      SharingService,
    ],
  })
  class AppModule {}

  await connect(config.mongoUri, {
    serverSelectionTimeoutMS: 5000,
    ...databaseOptions,
  });
  await Promise.all([
    Account.init(),
    InstitutionApplication.init(),
    IssuerMembership.init(),
    CredentialTemplate.init(),
    EmployerProfile.init(),
    ChainReference.init(),
    WalletLink.init(),
    WalletChallenge.init(),
    ChainIntent.init(),
    ChainCheckpoint.init(),
    Certificate.init(),
    CredentialShare.init(),
    VerificationReport.init(),
    OperationalEvent.init(),
  ]);
  const app = await NestFactory.create(AppModule);
  if (config.trustProxy)
    app.getHttpAdapter().getInstance().set("trust proxy", config.trustProxy);
  app.use(observeHttp(config.auditRetentionDays ?? 30));
  app.enableCors({ origin: config.origin });
  app.setGlobalPrefix("api/v1");
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      validationError: { target: false, value: false },
    }),
  );
  app.useGlobalFilters(new ApiErrors());
  return app;
}
