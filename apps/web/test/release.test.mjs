import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import process from "node:process";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const id = "0x" + "12".repeat(32);
const token = "a".repeat(43);
const sample = {
  status: "VALID",
  credentialId: id,
  checkedAt: "2026-12-02T09:00:00.000Z",
  network: "local",
  chainId: 31337,
  title: "TypeScript Foundations",
  institution: "Example Academy",
  transactionHash: "0x" + "34".repeat(32),
};

async function freePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

test(
  "public verification and private sharing work on desktop and mobile",
  { timeout: 60_000 },
  async (t) => {
    const port = await freePort();
    const root = `http://127.0.0.1:${port}`;
    const app = spawn(
      process.execPath,
      [
        require.resolve("next/dist/bin/next"),
        "start",
        "--hostname",
        "127.0.0.1",
        "--port",
        String(port),
      ],
      { stdio: "inherit" },
    );
    t.after(() => app.kill());
    let up = false;
    for (let retry = 0; retry < 30; retry++) {
      if (app.exitCode !== null) break;
      try {
        up = (await globalThis.fetch(root + "/verify")).ok;
      } catch {
        /* Server is starting. */
      }
      if (up) break;
      await setTimeout(300);
    }
    assert.ok(up, "Build the web app before running browser checks");
    const browser = await chromium.launch({
      headless: true,
      channel: process.env.TEST_BROWSER_CHANNEL ?? "chrome",
    });
    t.after(() => browser.close());

    for (const width of [360, 1280]) {
      const context = await browser.newContext({
        viewport: { width, height: 820 },
        acceptDownloads: true,
      });
      const page = await context.newPage();
      let status = "VALID";
      let available = true;
      await page.route("**/api/v1/**", async (route) => {
        const request = route.request();
        const url = request.url();
        const headers = {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        };
        if (request.method() === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        const json = (body, status = 200) =>
          route.fulfill({ status, headers, json: body });
        if (url.endsWith("/verification/" + id))
          return available
            ? json({ ...sample, status })
            : json(
                {
                  error: {
                    message:
                      "Verification is temporarily unavailable. Try again.",
                  },
                },
                503,
              );
        if (url.endsWith("/credential-shares/resolve")) {
          assert.equal(request.postDataJSON().token, token);
          assert.ok(!url.includes(token));
          return json({
            result: sample,
            details: { recipientName: "Demo Recipient" },
            expiresAt: sample.checkedAt,
          });
        }
        if (url.endsWith("/auth/login"))
          return json({ accessToken: "browser-fixture-token" });
        if (url.endsWith("/auth/me"))
          return json({
            accountType: "employer",
            email: "demo@example.test",
            name: "Demo Employer",
          });
        if (url.endsWith("/employers/me")) return json({ profile: null });
        if (url.endsWith("/employers/me/reports")) {
          return request.method() === "POST"
            ? json({ id: "report", snapshot: sample }, 201)
            : json({ reports: [] });
        }
        if (url.endsWith("/employers/me/reports/report/pdf")) {
          return route.fulfill({
            headers: { ...headers, "Content-Type": "application/pdf" },
            body: Buffer.from("%PDF-fixture"),
          });
        }
        return json({ error: { message: "Unexpected fixture request" } }, 404);
      });

      async function accessible() {
        const violations = (
          await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
            .analyze()
        ).violations;
        assert.deepEqual(
          violations.map((entry) => ({
            rule: entry.id,
            nodes: entry.nodes.map((node) => node.target),
          })),
          [],
        );
        assert.ok(
          await page.evaluate(
            () =>
              globalThis.document.documentElement.scrollWidth <=
              globalThis.innerWidth,
          ),
          `Layout overflows at ${width}px`,
        );
      }
      try {
        await page.goto(root + "/verify");
        await accessible();
        await page
          .getByLabel("Credential ID or verification URL")
          .fill(`${root}/verify/${id}`);
        await page
          .getByRole("button", { name: "Verify credential" })
          .press("Enter");
        await page.getByText("Valid", { exact: true }).waitFor();
        assert.equal(
          await page.getByText("Demo Recipient", { exact: true }).count(),
          0,
        );
        await accessible();
        status = "REVOKED";
        await page.getByRole("button", { name: "Check again" }).click();
        await page.getByText("Revoked", { exact: true }).waitFor();
        assert.equal(await page.getByText("Valid", { exact: true }).count(), 0);
        available = false;
        await page.getByRole("button", { name: "Check again" }).click();
        await page
          .getByRole("alert")
          .getByText("Verification is temporarily unavailable. Try again.")
          .waitFor();

        const shared = await page.goto(root + "/share#token=" + token);
        assert.equal(shared.headers()["x-robots-tag"], "noindex, nofollow");
        assert.equal(shared.headers()["referrer-policy"], "no-referrer");
        await page.getByText("Demo Recipient", { exact: true }).waitFor();
        await accessible();

        await page.goto(root + "/login");
        await page.getByLabel("Email address").fill("demo@example.test");
        await page.getByLabel("Password").fill("browser-fixture-password");
        await page.getByRole("button", { name: "Sign in" }).click();
        await page
          .getByRole("heading", { name: "Employer workspace" })
          .waitFor();
        await page.getByLabel("Credential ID or verification URL").fill(id);
        await page
          .getByRole("button", { name: "Verify and save report" })
          .click();
        await page.getByText("Valid", { exact: true }).waitFor();
        await accessible();
        const download = page.waitForEvent("download");
        await page.getByRole("button", { name: "Download report PDF" }).click();
        assert.equal(
          (await download).suggestedFilename(),
          "skill-trust-report-report.pdf",
        );
      } finally {
        await context.close();
      }
    }
  },
);
