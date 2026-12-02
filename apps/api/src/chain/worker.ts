import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { Account } from "../accounts";
import { CONFIG, type AppConfig } from "../config";
import { InstitutionApplication } from "../institutions";
import { mailTransport } from "../mail";
import { readPayload } from "./credentials";
import { credentialAbi } from "./abi";
import {
  Certificate,
  ChainCheckpoint,
  ChainIntent,
  type Intent,
} from "./records";
import { ChainService, transactionKey } from "./service";

const liveStates = [
  "AWAITING_SIGNATURE",
  "SUBMITTED",
  "CONFIRMING",
  "UNRESOLVED",
];
const reconcilableStates = [...liveStates, "REVERTED", "SUPERSEDED"];

async function renderCertificate(
  record: Intent,
  institution: string,
  verificationUrl: string,
) {
  const payload = readPayload(record);
  const qr = await QRCode.toBuffer(verificationUrl, {
    width: 256,
    margin: 4,
    errorCorrectionLevel: "M",
  });
  const document = new PDFDocument({ size: "A4", margin: 55 });
  return new Promise<Buffer>((resolve, reject) => {
    const buffers: Buffer[] = [];
    document.on("data", (data: Buffer) => buffers.push(data));
    document.once("error", reject);
    document.once("end", () => resolve(Buffer.concat(buffers)));
    document.fontSize(12).fillColor("#1d4ed8").text("SKILL TRUST");
    document
      .moveDown()
      .fontSize(30)
      .fillColor("#0f172a")
      .text(payload.claims.title);
    document.moveDown().fontSize(16).text(payload.claims.recipientName);
    document
      .moveDown()
      .fontSize(12)
      .text(`Issuer: ${institution}`)
      .text(`Issue date: ${payload.issuedAt.slice(0, 10)}`);
    if (payload.expiresAt)
      document.text(`Expiry date: ${payload.expiresAt.slice(0, 10)}`);
    if (payload.claims.skills.length)
      document.text(`Skills: ${payload.claims.skills.join(", ")}`);
    document
      .moveDown()
      .fontSize(10)
      .text(`Credential ID: ${payload.credentialId}`, { width: 475 });
    document.moveDown().image(qr, { width: 125 });
    document
      .moveDown()
      .text(verificationUrl, { link: verificationUrl, underline: true });
    document.end();
  });
}

@Injectable()
export class ChainWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private failed = false;
  private readonly mail;

  constructor(
    private readonly service: ChainService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {
    this.mail = mailTransport(config, 3000);
  }

  onModuleInit() {
    if (!this.service.chain || this.config.chain?.worker === false) return;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = this.tick()
        .then(() => {
          this.failed = false;
        })
        .catch(() => {
          if (!this.failed)
            console.warn("Chain reconciliation paused. The worker will retry.");
          this.failed = true;
        })
        .finally(() => {
          this.running = undefined;
        });
    }, 2500);
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
    this.mail.close();
  }

  async tick() {
    await this.index();
    await this.deliver();
  }

  async index() {
    const chain = await this.service.confirmedHead();
    const { provider, key, block, firstBlock } = chain;
    const checkpoint = await ChainCheckpoint.findOne({ network: key });
    let next = firstBlock;
    if (checkpoint) {
      const previous = await provider.getBlock(checkpoint.block);
      if (previous?.hash !== checkpoint.hash || checkpoint.block > block) {
        await ChainIntent.updateMany(
          { network: key, confirmedBlock: { $exists: true } },
          {
            $set: { state: "UNRESOLVED" },
            $unset: { confirmedBlock: "", blockHash: "", transactionHash: "" },
          },
        );
        await ChainCheckpoint.deleteOne({ _id: checkpoint._id });
      } else {
        next = checkpoint.block + 1;
      }
    }
    let indexedThrough = next - 1;
    if (next <= block) {
      const end = Math.min(block, next + 499);
      const endBlock = await provider.getBlock(end);
      if (!endBlock?.hash) throw new Error("Confirmation block unavailable");
      const logs = await provider.getLogs({
        address: Object.values(chain.manifest.registries).map(
          (entry) => entry.address,
        ),
        fromBlock: next,
        toBlock: end,
      });
      if ((await provider.getBlock(end))?.hash !== endBlock.hash)
        throw new Error("Chain reorganized during indexing");
      for (const log of logs) {
        if (!log.topics[0] || log.removed) continue;
        const tx = await provider.getTransaction(log.transactionHash);
        if (!tx || tx.blockHash !== log.blockHash) {
          throw new Error(
            "Registry transaction is not visible in the indexed block",
          );
        }
        if (
          !tx.to ||
          tx.value !== 0n ||
          Number(tx.chainId) !== chain.manifest.chainId ||
          tx.to.toLowerCase() !== log.address.toLowerCase()
        )
          continue;
        const callKey = transactionKey(tx.from, tx.to, tx.data);
        const filter = {
          network: key,
          callKey,
          eventTopic: log.topics[0],
          firstPossibleBlock: { $lte: log.blockNumber },
          state: { $in: reconcilableStates },
        };
        const update = {
          $set: {
            state: "CONFIRMED",
            transactionHash: tx.hash,
            nonce: tx.nonce,
            confirmedBlock: log.blockNumber,
            blockHash: log.blockHash,
          },
        };
        if (
          log.topics[0] ===
          credentialAbi.getEvent("CredentialRevoked")?.topicHash
        ) {
          // Several previews can describe the same wallet call. A revocation produces one audit entry and notification.
          if (
            await ChainIntent.exists({
              network: key,
              callKey,
              transactionHash: tx.hash,
              state: "CONFIRMED",
            })
          )
            continue;
          const reported = await ChainIntent.findOneAndUpdate(
            { ...filter, candidateHash: tx.hash },
            update,
          );
          if (!reported)
            await ChainIntent.findOneAndUpdate(filter, update, {
              sort: { _id: 1 },
            });
        } else {
          await ChainIntent.updateMany(filter, update);
        }
      }
      await ChainCheckpoint.updateOne(
        { network: key },
        { $set: { block: end, hash: endBlock.hash } },
        { upsert: true },
      );
      indexedThrough = end;
    }
    const pending = await ChainIntent.find({
      network: key,
      candidateHash: { $exists: true },
      state: { $in: liveStates },
    })
      .sort({ updatedAt: 1 })
      .limit(50);
    for (const candidate of pending) {
      if (!candidate.candidateHash) continue;
      const receipt = await provider.getTransactionReceipt(
        candidate.candidateHash,
      );
      if (receipt) {
        const filter = {
          _id: candidate._id,
          candidateHash: candidate.candidateHash,
          state: { $in: liveStates },
        };
        if (receipt.status === 0 && receipt.blockNumber <= block) {
          await ChainIntent.updateOne(filter, {
            $set: {
              state: "REVERTED",
              confirmedBlock: receipt.blockNumber,
              blockHash: receipt.blockHash,
            },
          });
        } else if (receipt.status === 1) {
          await ChainIntent.updateOne(filter, {
            $set: {
              state:
                receipt.blockNumber <= indexedThrough
                  ? "UNRESOLVED"
                  : "CONFIRMING",
            },
          });
        }
      } else if (
        candidate.nonce != null &&
        indexedThrough === block &&
        block >= candidate.firstPossibleBlock
      ) {
        if (
          (await provider.getTransactionCount(candidate.from, block)) >
          candidate.nonce
        ) {
          const anchor = await provider.getBlock(block);
          if (!anchor?.hash)
            throw new Error("Nonce confirmation block unavailable");
          // The confirmed nonce was consumed and all eligible logs through this block have been searched.
          await ChainIntent.updateOne(
            {
              _id: candidate._id,
              candidateHash: candidate.candidateHash,
              state: { $in: liveStates },
            },
            {
              $set: {
                state: "SUPERSEDED",
                confirmedBlock: block,
                blockHash: anchor.hash,
              },
            },
          );
        }
      }
    }
    await ChainIntent.updateMany(
      {
        network: key,
        state: { $in: ["SUBMITTED", "AWAITING_SIGNATURE"] },
        createdAt: { $lt: new Date(Date.now() - 120_000) },
      },
      { $set: { state: "UNRESOLVED" } },
    );
  }

  private async deliver() {
    const key = this.service.configured().key;
    const ready = await ChainIntent.find({
      network: key,
      kind: { $in: ["ISSUE", "REVOKE"] },
      state: "CONFIRMED",
      notificationSentAt: { $exists: false },
      $or: [
        { notificationRetryAt: { $exists: false } },
        { notificationRetryAt: { $lte: new Date() } },
      ],
    }).limit(10);
    for (const item of ready) {
      const now = new Date();
      const lease = randomUUID();
      const record = await ChainIntent.findOneAndUpdate(
        {
          _id: item._id,
          state: "CONFIRMED",
          notificationSentAt: { $exists: false },
          $or: [
            { notificationRetryAt: { $exists: false } },
            { notificationRetryAt: { $lte: now } },
          ],
        },
        {
          $set: {
            notificationLease: lease,
            notificationRetryAt: new Date(now.getTime() + 60_000),
          },
        },
        { returnDocument: "after" },
      );
      if (!record) continue;
      try {
        const target = record.credentialId ?? record.targetCredentialId;
        const verificationUrl = new URL(`/verify/${target}`, this.config.origin)
          .href;
        if (
          record.kind === "ISSUE" &&
          !(await Certificate.exists({ intent: record._id }))
        ) {
          const institution = await InstitutionApplication.findById(
            record.institution,
          ).select("name");
          const pdf = await renderCertificate(
            record,
            institution?.name ?? "Institution",
            verificationUrl,
          );
          await Certificate.updateOne(
            { intent: record._id },
            { $setOnInsert: { pdf } },
            { upsert: true },
          );
        }
        const recipient = await Account.findOne({
          _id: record.recipient,
          emailVerified: true,
          suspended: false,
        }).select("email");
        if (
          recipient &&
          (await ChainIntent.exists({
            _id: record._id,
            state: "CONFIRMED",
            notificationLease: lease,
          }))
        ) {
          const issue =
            record.kind === "ISSUE"
              ? record
              : await ChainIntent.findOne({
                  network: key,
                  credentialId: target,
                  kind: "ISSUE",
                });
          if (!issue) throw new Error("Credential for notification not found.");
          const payload = readPayload(issue);
          const revoked = record.kind === "REVOKE";
          await this.mail.sendMail({
            from: this.config.smtpFrom,
            to: recipient.email,
            messageId: `<credential-${record.id}@skill-trust.test>`,
            subject: revoked
              ? "A credential was revoked in Skill Trust"
              : "A credential is ready in Skill Trust",
            text: revoked
              ? `${payload.claims.title} was revoked. Credential ID: ${target}. Check its current status at ${verificationUrl}.`
              : `${payload.claims.title} was issued on ${payload.issuedAt.slice(0, 10)}. Credential ID: ${target}. Sign in at ${new URL("/dashboard", this.config.origin).href} to view and download it.`,
          });
        }
        await ChainIntent.updateOne(
          { _id: record._id, notificationLease: lease },
          {
            $set: { notificationSentAt: new Date() },
            $unset: { notificationLease: "", notificationRetryAt: "" },
          },
        );
      } catch {
        // The persisted retry timestamp also allows a restarted worker to reclaim this item.
        console.warn("Certificate generation or notification will retry.");
      }
    }
  }
}
