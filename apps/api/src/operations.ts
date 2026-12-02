import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { NextFunction, Request, Response } from "express";
import { model, Schema } from "mongoose";
import { authenticatedAccount } from "./account-access";
import { ChainCheckpoint, ChainIntent } from "./chain/records";
import { ChainService } from "./chain/service";
import { InstitutionApplication } from "./institutions";

export const OperationalEvent = model(
  "OperationalEvent",
  new Schema({
    kind: {
      type: String,
      enum: ["VERIFICATION", "SECURITY", "SERVICE"],
      required: true,
    },
    status: { type: Number, required: true },
    durationMs: { type: Number, required: true },
    occurredAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  }).index({ occurredAt: -1 }),
);

export function observeHttp(retentionDays: number) {
  return (request: Request, response: Response, next: NextFunction) => {
    const start = performance.now();
    response.once("finish", () => {
      const status = response.statusCode;
      const verification = request.path.startsWith("/api/v1/verification/");
      const kind = verification
        ? "VERIFICATION"
        : [401, 403, 429].includes(status)
          ? "SECURITY"
          : status >= 500
            ? "SERVICE"
            : undefined;
      if (!kind) return;
      const now = Date.now();
      void OperationalEvent.create({
        kind,
        status,
        durationMs: Math.round(performance.now() - start),
        occurredAt: new Date(now),
        expiresAt: new Date(now + retentionDays * 86400_000),
      }).catch(() => undefined);
    });
    next();
  };
}

@Controller("admin/operations")
export class OperationsController {
  constructor(
    private readonly jwt: JwtService,
    private readonly chain: ChainService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async view(@Headers("authorization") auth?: string) {
    const account = await authenticatedAccount(this.jwt, auth);
    if (account.accountType !== "platform_admin")
      throw new ForbiddenException(
        "Platform administrator access is required.",
      );
    const network = this.chain.chain?.key;
    const since = new Date(Date.now() - 24 * 3600_000);
    const [events, grouped, decisions, transactions, checkpoint, head] =
      await Promise.all([
        OperationalEvent.find({ occurredAt: { $gte: since } })
          .sort({ occurredAt: -1 })
          .limit(40),
        OperationalEvent.aggregate([
          { $match: { occurredAt: { $gte: since } } },
          {
            $group: {
              _id: { kind: "$kind", status: "$status" },
              count: { $sum: 1 },
            },
          },
        ]),
        InstitutionApplication.find({ "reviewHistory.0": { $exists: true } })
          .select("name reviewHistory")
          .sort({ updatedAt: -1 })
          .limit(20),
        network
          ? ChainIntent.find({ network }).sort({ updatedAt: -1 }).limit(30)
          : [],
        network ? ChainCheckpoint.findOne({ network }) : null,
        network ? this.chain.confirmedHead().catch(() => null) : null,
      ]);
    const delay =
      head && checkpoint ? Math.max(0, head.block - checkpoint.block) : null;
    const alerts: string[] = [];
    if (network && !head)
      alerts.push("Confirmed blockchain reads are unavailable.");
    if (network && head && !checkpoint)
      alerts.push("The worker has not created a checkpoint.");
    if (delay !== null && delay > 10)
      alerts.push("The indexer is more than ten confirmed blocks behind.");
    if (grouped.some((event) => event._id.status >= 500))
      alerts.push("At least one service request failed in the last 24 hours.");
    return {
      alerts,
      chain: {
        configured: Boolean(network),
        confirmedHead: head?.block ?? null,
        indexedThrough: checkpoint?.block ?? null,
        lag: delay,
      },
      metrics: grouped.map((event) => ({
        kind: event._id.kind,
        status: event._id.status,
        count: event.count,
      })),
      events: events.map((event) => ({
        kind: event.kind,
        status: event.status,
        durationMs: event.durationMs,
        at: event.occurredAt.toISOString(),
      })),
      audit: decisions
        .flatMap((record) =>
          record.reviewHistory.map((event) => ({
            institution: record.name,
            action: event.to,
            actor: event.actor.toString(),
            reason: event.reason,
            at: event.at.toISOString(),
          })),
        )
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 30),
      transactions: transactions.map((record) => ({
        id: record.id,
        kind: record.kind,
        state: record.state,
        transactionHash: record.transactionHash ?? record.candidateHash ?? null,
        credentialId: record.targetCredentialId ?? record.credentialId ?? null,
        reason: record.revocationReason ?? null,
        at: record.updatedAt.toISOString(),
      })),
    };
  }
}
