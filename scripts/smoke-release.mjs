import assert from "node:assert/strict";
import console from "node:console";
import { randomBytes } from "node:crypto";
import process from "node:process";
import { URL } from "node:url";

function origin(name) {
  const value = new URL(process.env[name] ?? "");
  assert.ok(
    ["https:", "http:"].includes(value.protocol) &&
      value.href === value.origin + "/",
  );
  assert.ok(
    value.protocol === "https:" ||
      ["localhost", "127.0.0.1", "[::1]"].includes(value.hostname),
    "Hosted checks require HTTPS",
  );
  return value.origin;
}
const api = origin("RELEASE_API_ORIGIN");
const web = origin("RELEASE_WEB_ORIGIN");
async function request(url) {
  const response = await globalThis.fetch(url, {
    signal: globalThis.AbortSignal.timeout(8000),
    redirect: "error",
  });
  assert.equal(response.status, 200, url);
  return response;
}
assert.equal(
  (await (await request(api + "/api/v1/health")).json()).status,
  "ok",
);
const homepage = await request(web + "/verify");
assert.match(await homepage.text(), /Verify a credential/);
const share = await request(web + "/share");
assert.equal(share.headers.get("referrer-policy"), "no-referrer");
assert.match(share.headers.get("x-robots-tag") ?? "", /noindex/);

const valid = process.env.RELEASE_VALID_CREDENTIAL_ID;
const revoked = process.env.RELEASE_REVOKED_CREDENTIAL_ID;
const samples = [[`0x${randomBytes(32).toString("hex")}`, "NOT_FOUND"]];
if (valid) samples.push([valid, "VALID"]);
if (revoked) samples.push([revoked, "REVOKED"]);
const publicFields = new Set([
  "credentialId",
  "checkedAt",
  "status",
  "network",
  "chainId",
  "title",
  "institution",
  "issuedAt",
  "expiresAt",
  "transactionHash",
  "institutionActive",
]);
for (const [id, status] of samples) {
  assert.match(id, /^0x[0-9a-f]{64}$/);
  const response = await request(api + "/api/v1/verification/" + id);
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  const result = await response.json();
  assert.equal(result.status, status);
  assert.ok(Object.keys(result).every((key) => publicFields.has(key)));
  if (status !== "NOT_FOUND") await request(web + "/verify/" + id);
}
console.log(
  `Release smoke passed with ${samples.length} verification sample(s).`,
);
