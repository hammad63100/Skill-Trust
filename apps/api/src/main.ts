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
  ValidationPipe,
} from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import type { Response } from "express";
import { connect, connection } from "mongoose";
import { Account } from "./accounts";
import { AuthController } from "./auth";
import { CONFIG, loadConfig } from "./config";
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

async function bootstrap() {
  const config = loadConfig();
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
    ],
    providers: [
      { provide: CONFIG, useValue: config },
      { provide: APP_GUARD, useClass: ThrottlerGuard },
    ],
  })
  class AppModule {}

  await connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([
    Account.init(),
    InstitutionApplication.init(),
    IssuerMembership.init(),
    CredentialTemplate.init(),
    EmployerProfile.init(),
  ]);
  const app = await NestFactory.create(AppModule);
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
  await app.listen(config.port, "127.0.0.1");
}

bootstrap().catch(async (error: unknown) => {
  const kind = error instanceof Error ? error.name : "UnknownError";
  console.error(
    `Skill Trust API startup failed (${kind}). Check environment variables and MongoDB availability.`,
  );
  await connection.close().catch(() => undefined);
  process.exitCode = 1;
});
