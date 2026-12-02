import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import test from "node:test";
import { URL } from "node:url";
import { hexlify, JsonRpcProvider, toBeHex } from "ethers";
import mongoose from "mongoose";
import { credentialCommitment } from "@skill-trust/shared";
import { deployRegistries } from "../../../packages/contracts/scripts/registries.mjs";
import { Account } from "../dist/accounts.js";
import { createApp } from "../dist/app.js";
import { ChainIntent, ChainCheckpoint } from "../dist/chain/records.js";
import { ChainWorker } from "../dist/chain/worker.js";
import { CredentialShare } from "../dist/chain/shares.js";
import { hashPassword } from "../dist/password.js";

const listen = (server) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
const close = (server) => new Promise((resolve) => server.close(resolve));
const loopback = (raw, protocol) => {
  const url = new URL(raw);
  assert.equal(url.protocol, protocol);
  assert.ok(
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname),
    "Use disposable local services",
  );
  return raw;
};

test(
  "credential lifecycle verifies, shares, reports and revokes through live local services",
  { timeout: 90_000 },
  async (t) => {
    const mongoUri = loopback(
      process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017",
      "mongodb:",
    );
    const rpc = loopback(
      process.env.TEST_CHAIN_RPC_URL ?? "http://127.0.0.1:8545",
      "http:",
    );
    const database = `skill_trust_phase3_${randomUUID().replaceAll("-", "")}`;
    const temp = await mkdtemp(join(tmpdir(), "skill-trust-phase3-"));
    const manifest = join(temp, "manifest.json");
    const provider = new JsonRpcProvider(rpc, undefined, { cacheTimeout: -1 });
    let offline = false;
    let app;
    let base;
    let mail = "";
    const smtp = createTcpServer((socket) => {
      socket.setEncoding("utf8");
      socket.write("220 test local\r\n");
      let buffer = "";
      let data = false;
      socket.on("data", (chunk) => {
        buffer += chunk;
        for (;;) {
          const end = buffer.indexOf("\r\n");
          if (end < 0) return;
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (data && line === ".") {
            data = false;
            socket.write("250 queued\r\n");
          } else if (data) mail += `${line}\n`;
          else if (line === "DATA") {
            data = true;
            socket.write("354 send message\r\n");
          } else if (line === "QUIT") socket.end("221 bye\r\n");
          else socket.write("250 OK\r\n");
        }
      });
    });
    const proxy = createHttpServer(async (request, response) => {
      if (offline) {
        response.writeHead(502).end("offline");
        return;
      }
      try {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const reply = await globalThis.fetch(rpc, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: Buffer.concat(chunks),
        });
        response
          .writeHead(reply.status, { "Content-Type": "application/json" })
          .end(await reply.text());
      } catch {
        response.writeHead(502).end("upstream offline");
      }
    });
    t.after(async () => {
      await provider.send("evm_setAutomine", [true]).catch(() => undefined);
      provider.destroy();
      await app?.close();
      if (
        mongoose.connection.name === database &&
        mongoose.connection.readyState === 1
      )
        await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
      await Promise.all([close(smtp), close(proxy)]);
      await rm(temp, { recursive: true, force: true });
    });
    const [smtpPort, proxyPort] = await Promise.all([
      listen(smtp),
      listen(proxy),
    ]);
    assert.equal((await provider.getNetwork()).chainId, 31337n);
    const [adminWallet, institutionWallet, issuerWallet, outsiderWallet] =
      await Promise.all([0, 1, 2, 3].map((index) => provider.getSigner(index)));
    const deployed = await deployRegistries(
      adminWallet,
      adminWallet.address,
      adminWallet.address,
    );
    await writeFile(
      manifest,
      JSON.stringify({
        manifestVersion: 1,
        network: "local",
        chainId: 31337,
        confirmations: 2,
        registries: Object.fromEntries(
          Object.entries(deployed).map(
            ([name, { address, deploymentBlock }]) => [
              name,
              { address, deploymentBlock },
            ],
          ),
        ),
      }),
    );
    const config = {
      mongoUri,
      jwtKey: randomBytes(32),
      port: 0,
      origin: "http://localhost:3000",
      smtpHost: "127.0.0.1",
      smtpPort,
      smtpFrom: "no-reply@example.test",
      chain: { rpc: `http://127.0.0.1:${proxyPort}`, manifest, worker: false },
    };
    async function start() {
      app = await createApp(config, { dbName: database });
      await app.listen(0, "127.0.0.1");
      base = (await app.getUrl()) + "/api/v1";
    }
    await start();
    const password = "phase3-test-only-password";
    const passwordHash = await hashPassword(password);
    async function call(expected, method, path, actor, payload, raw = false) {
      const response = await globalThis.fetch(base + path, {
        method,
        headers: {
          ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}),
          ...(payload ? { "Content-Type": "application/json" } : {}),
        },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      if (raw) {
        assert.equal(response.status, expected);
        return response;
      }
      const body = response.status === 204 ? undefined : await response.json();
      assert.equal(
        response.status,
        expected,
        `${method} ${path}: ${JSON.stringify(body?.error ?? "")}`,
      );
      return body;
    }
    async function user(accountType, name) {
      const email = `${randomUUID()}@example.test`;
      await Account.create({
        accountType,
        name,
        email,
        emailVerified: true,
        passwordHash,
      });
      const { accessToken } = await call(
        200,
        "POST",
        "/auth/login",
        undefined,
        { email, password },
      );
      return { email, token: accessToken };
    }
    async function link(user, signer, replay = false) {
      const challenge = await call(
        201,
        "POST",
        "/chain/wallet/challenge",
        user,
        { address: signer.address },
      );
      const input = {
        challengeId: challenge.challengeId,
        signature: await signer.signMessage(challenge.message),
      };
      await call(200, "POST", "/chain/wallet/verify", user, input);
      if (replay) await call(400, "POST", "/chain/wallet/verify", user, input);
    }
    async function mine() {
      await provider.send("evm_mine", []);
      await app.get(ChainWorker).tick();
    }
    const actor = await user("platform_admin", "Platform Admin");
    const institution = await user("institution", "Institution Admin");
    const issuer = await user("student", "Credential Issuer");
    const student = await user("student", "Credential Student");
    const outsider = await user("student", "Other Student");
    await link(actor, adminWallet, true);
    await link(institution, institutionWallet);
    await link(issuer, issuerWallet);

    await call(201, "POST", "/institutions", institution, {
      name: "Phase Three Academy",
      officialEmail: "office@example.edu",
      website: "https://example.edu",
      country: "Pakistan",
      institutionType: "academy",
      representative: "Test Administrator",
      accreditation: "Fixture accreditation record",
    });
    const { applications } = await call(
      200,
      "GET",
      "/admin/applications",
      actor,
    );
    const review = `/admin/applications/${applications[0].id}`;
    for (const status of ["UNDER_REVIEW", "APPROVED"])
      await call(200, "PATCH", review, actor, {
        status,
        reason: "Test workflow review",
      });
    await mine();

    async function govern(kind, owner, signer) {
      const { actions } = await call(200, "GET", "/chain/governance", owner);
      const action = actions.find(
        (item) => item.kind === kind && item.state === "READY",
      );
      assert.ok(action, `${kind} action available`);
      const prepared = await call(201, "POST", "/chain/governance", owner, {
        kind,
        recordId: action.recordId,
        requestId: randomUUID(),
      });
      const sent = await signer.sendTransaction({
        to: prepared.transaction.to,
        data: prepared.transaction.data,
      });
      await sent.wait();
      await mine();
      const updated = await call(200, "GET", "/chain/governance", owner);
      assert.equal(
        updated.actions.find(
          (item) => item.recordId === action.recordId && item.kind === kind,
        ).state,
        "CONFIRMED",
      );
    }
    await govern("REGISTER", actor, adminWallet);

    const roster = "/institutions/me/issuers";
    const { issuer: invitation } = await call(
      201,
      "POST",
      roster,
      institution,
      { email: issuer.email, permissions: ["ISSUE_CREDENTIAL"] },
    );
    await call(
      204,
      "POST",
      `/users/me/issuer-memberships/${invitation.id}/accept`,
      issuer,
    );
    await govern("PERMISSIONS", institution, institutionWallet);
    const { template } = await call(
      201,
      "POST",
      "/institutions/me/templates",
      institution,
      {
        title: "TypeScript Foundations",
        credentialType: "course-completion",
        description: "",
        skills: ["TypeScript"],
        optionalFields: ["expiryDate"],
      },
    );
    await call(
      200,
      "POST",
      `/institutions/me/templates/${template.templateId}/versions/1/approve`,
      institution,
    );
    await govern("SCHEMA", institution, institutionWallet);
    const { templates } = await call(
      200,
      "GET",
      "/chain/credentials/options",
      issuer,
    );
    assert.equal(templates[0].id, template.id);

    const issuance = {
      expiresOn: new Date(Date.now() + 86400_000 * 3)
        .toISOString()
        .slice(0, 10),
      templateVersionId: template.id,
      recipientEmail: student.email,
      requestId: randomUUID(),
    };
    const prepared = await call(
      201,
      "POST",
      "/chain/credentials",
      issuer,
      issuance,
    );
    await call(
      404,
      "POST",
      "/chain/intents/" + prepared.id + "/submitted",
      outsider,
      { hash: "0x" + "01".repeat(32) },
    );
    const repeated = await call(
      201,
      "POST",
      "/chain/credentials",
      issuer,
      issuance,
    );
    assert.equal(repeated.credentialId, prepared.credentialId);
    const draft = await ChainIntent.findById(prepared.id);
    assert.equal(
      credentialCommitment(JSON.parse(draft.credentialPayload)),
      prepared.preview.commitment,
    );
    assert.deepEqual(
      await call(200, "GET", "/chain/credentials/mine", student),
      { credentials: [] },
    );
    await assert.rejects(() =>
      outsiderWallet.call({
        to: prepared.transaction.to,
        data: prepared.transaction.data,
      }),
    );

    const snapshot = await provider.send("evm_snapshot", []);
    await provider.send("evm_setAutomine", [false]);
    const nonce = toBeHex(
      await provider.getTransactionCount(issuerWallet.address, "pending"),
    );
    const gasPrice = 10_000_000_000n;
    const tx = {
      from: issuerWallet.address,
      to: prepared.transaction.to,
      data: prepared.transaction.data,
      gas: "0x927c0",
      nonce,
    };
    const first = await provider.send("eth_sendTransaction", [
      { ...tx, gasPrice: toBeHex(gasPrice) },
    ]);
    await call(201, "POST", `/chain/intents/${prepared.id}/submitted`, issuer, {
      hash: first,
    });
    const replacement = await provider.send("eth_sendTransaction", [
      { ...tx, gasPrice: toBeHex(gasPrice * 2n) },
    ]);
    assert.notEqual(replacement, first);
    await provider.send("evm_mine", []);
    assert.deepEqual(
      await call(200, "GET", "/chain/credentials/mine", student),
      { credentials: [] },
    );
    await provider.send("evm_setAutomine", [true]);
    await provider.send("evm_mine", []);

    offline = true;
    await assert.rejects(() => app.get(ChainWorker).index());
    assert.deepEqual(
      await call(200, "GET", "/chain/credentials/mine", student),
      { credentials: [] },
    );
    offline = false;
    await app.close();
    await start();
    await app.get(ChainWorker).tick();
    const { credentials } = await call(
      200,
      "GET",
      "/chain/credentials/mine",
      student,
    );
    assert.equal(credentials.length, 1);
    assert.equal(credentials[0].transactionHash, replacement);
    assert.equal(credentials[0].documentReady, true);
    const stored = await deployed.credential.contract.getCredential(
      prepared.credentialId,
    );
    assert.equal(stored.commitment, prepared.preview.commitment);
    await assert.rejects(() =>
      issuerWallet.call({
        to: prepared.transaction.to,
        data: prepared.transaction.data,
      }),
    );
    assert.ok(mail.includes("A credential is ready in Skill Trust"));
    await call(
      404,
      "GET",
      `/chain/credentials/mine/${prepared.credentialId}`,
      outsider,
    );
    const details = await call(
      200,
      "GET",
      `/chain/credentials/mine/${prepared.credentialId}`,
      student,
    );
    assert.equal(details.recipientName, "Credential Student");
    assert.equal(details.commitment, prepared.preview.commitment);
    await call(
      404,
      "GET",
      `/chain/credentials/mine/${prepared.credentialId}/pdf`,
      outsider,
    );
    const pdf = await call(
      200,
      "GET",
      `/chain/credentials/mine/${prepared.credentialId}/pdf`,
      student,
      undefined,
      true,
    );
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
    assert.equal(
      hexlify(new Uint8Array(await pdf.arrayBuffer()).slice(0, 4)),
      "0x25504446",
    );

    const checkpoint = await ChainCheckpoint.findOne();
    assert.ok(checkpoint.hash);
    assert.equal(await provider.send("evm_revert", [snapshot]), true);
    await app.get(ChainWorker).index();
    assert.deepEqual(
      await call(200, "GET", "/chain/credentials/mine", student),
      { credentials: [] },
    );
    const replay = await issuerWallet.sendTransaction({
      to: prepared.transaction.to,
      data: prepared.transaction.data,
    });
    await replay.wait();
    await mine();
    assert.equal(
      (await call(200, "GET", "/chain/credentials/mine", student))
        .credentials[0].transactionHash,
      replay.hash,
    );

    const failed = await call(201, "POST", "/chain/credentials", issuer, {
      ...issuance,
      requestId: randomUUID(),
    });
    await (await deployed.credential.contract.setIssuancePaused(true)).wait();
    await provider.send("evm_setAutomine", [false]);
    const reverted = await provider.send("eth_sendTransaction", [
      {
        from: issuerWallet.address,
        to: failed.transaction.to,
        data: failed.transaction.data,
        gas: "0x927c0",
      },
    ]);
    await call(201, "POST", `/chain/intents/${failed.id}/submitted`, issuer, {
      hash: reverted,
    });
    await provider.send("evm_mine", []);
    await provider.send("evm_setAutomine", [true]);
    await mine();
    assert.equal((await ChainIntent.findById(failed.id)).state, "REVERTED");
    assert.equal(
      (await call(200, "GET", "/chain/credentials/mine", student)).credentials
        .length,
      1,
    );

    const target = prepared.credentialId;
    const verification = `/verification/${target}`;
    const sharing = `/credential-shares/${target}`;
    const reports = "/employers/me/reports";
    const employer = await user("employer", "Demo Employer");
    const otherEmployer = await user("employer", "Other Employer");
    const good = await call(200, "GET", verification);
    assert.equal(good.status, "VALID");
    assert.equal(good.transactionHash, replay.hash);
    assert.equal(good.title, "TypeScript Foundations");
    assert.ok(!JSON.stringify(good).includes("Credential Student"));
    assert.equal(
      (await call(200, "GET", "/verification/" + "0x" + "99".repeat(32)))
        .status,
      "NOT_FOUND",
    );
    assert.equal(
      (await call(200, "GET", "/verification/" + failed.credentialId)).status,
      "INVALID",
    );

    const samples = [];
    for (let count = 0; count < 5; count++) {
      const start = globalThis.performance.now();
      assert.equal((await call(200, "GET", verification)).status, "VALID");
      samples.push(Math.round(globalThis.performance.now() - start));
    }
    samples.sort((a, b) => a - b);
    t.diagnostic(
      `Sequential local verification samples (ms): ${samples.join(", ")}`,
    );
    assert.ok(
      samples.at(-1) < 3000,
      "All five local verification requests meet the planned 3 s target",
    );

    t.mock.timers.enable({
      apis: ["Date"],
      now: new Date(`${issuance.expiresOn}T00:00:01.000Z`),
    });
    try {
      assert.equal((await call(200, "GET", verification)).status, "EXPIRED");
    } finally {
      t.mock.timers.reset();
    }

    const tampered = JSON.parse(draft.credentialPayload);
    tampered.claims.recipientName = "Synthetic tampered recipient";
    await ChainIntent.collection.updateOne(
      { _id: draft._id },
      { $set: { credentialPayload: JSON.stringify(tampered) } },
    );
    const invalid = await call(200, "GET", verification);
    assert.equal(invalid.status, "INVALID");
    assert.ok(!JSON.stringify(invalid).includes(tampered.claims.recipientName));
    await ChainIntent.collection.updateOne(
      { _id: draft._id },
      { $set: { credentialPayload: draft.credentialPayload } },
    );
    offline = true;
    await call(503, "GET", verification);
    offline = false;

    await call(404, "POST", `${sharing}/create`, outsider, {
      fields: ["recipientName"],
      hours: 1,
    });
    const consent = await call(201, "POST", `${sharing}/create`, student, {
      fields: ["recipientName"],
      hours: 1,
    });
    const resolved = await call(
      200,
      "POST",
      "/credential-shares/resolve",
      undefined,
      { token: consent.token },
    );
    assert.deepEqual(resolved.details, { recipientName: "Credential Student" });
    assert.equal(resolved.result.status, "VALID");
    const report = await call(201, "POST", reports, employer, {
      credentialId: target,
      consentToken: consent.token,
    });
    assert.equal(report.snapshot.status, "VALID");
    assert.ok(!JSON.stringify(report).includes("Credential Student"));
    assert.deepEqual(await call(200, "GET", reports, otherEmployer), {
      reports: [],
    });
    await call(404, "GET", `${reports}/${report.id}/pdf`, otherEmployer);
    const reportPdf = await call(
      200,
      "GET",
      `${reports}/${report.id}/pdf`,
      employer,
      undefined,
      true,
    );
    assert.equal(reportPdf.headers.get("content-type"), "application/pdf");
    assert.equal(
      Buffer.from((await reportPdf.arrayBuffer()).slice(0, 4)).toString(
        "ascii",
      ),
      "%PDF",
    );
    await call(204, "DELETE", `${sharing}/${consent.share.id}`, student);
    await call(404, "POST", "/credential-shares/resolve", undefined, {
      token: consent.token,
    });
    const expired = await call(201, "POST", `${sharing}/create`, student, {
      fields: ["skills"],
      hours: 1,
    });
    await CredentialShare.findByIdAndUpdate(expired.share.id, {
      expiresAt: new Date(Date.now() - 5000),
    });
    await call(404, "POST", "/credential-shares/resolve", undefined, {
      token: expired.token,
    });

    const revoke = {
      credentialId: target,
      reason: "ISSUED_IN_ERROR",
      requestId: randomUUID(),
    };
    await call(404, "POST", "/chain/revocations", issuer, revoke);
    await call(200, "PATCH", review, actor, {
      status: "SUSPENDED",
      reason: "Synthetic suspension check",
    });
    await govern("SUSPEND", actor, adminWallet);
    const historical = await call(200, "GET", verification);
    assert.equal(historical.status, "VALID");
    assert.equal(historical.institutionActive, false);
    const revocation = await call(
      201,
      "POST",
      "/chain/revocations",
      institution,
      revoke,
    );
    const duplicatePreview = await call(
      201,
      "POST",
      "/chain/revocations",
      institution,
      { ...revoke, requestId: randomUUID() },
    );
    const revoked = await institutionWallet.sendTransaction({
      to: revocation.transaction.to,
      data: revocation.transaction.data,
    });
    await revoked.wait();
    assert.equal((await call(200, "GET", verification)).status, "PENDING");
    await mine();
    assert.equal((await call(200, "GET", verification)).status, "REVOKED");
    assert.ok(mail.includes("A credential was revoked in Skill Trust"));
    assert.equal(
      (mail.match(/A credential was revoked in Skill Trust/g) ?? []).length,
      1,
    );
    assert.notEqual(
      (await ChainIntent.findById(duplicatePreview.id)).state,
      "CONFIRMED",
    );
    assert.equal(
      (await call(201, "POST", reports, employer, { credentialId: target }))
        .snapshot.status,
      "REVOKED",
    );
    await call(403, "GET", "/admin/operations", employer);
    const operations = await call(200, "GET", "/admin/operations", actor);
    assert.ok(
      operations.transactions.some(
        (item) => item.kind === "REVOKE" && item.state === "CONFIRMED",
      ),
    );
    assert.ok(operations.audit.some((item) => item.action === "APPROVED"));
  },
);
