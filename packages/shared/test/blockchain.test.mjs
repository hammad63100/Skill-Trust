import assert from "node:assert/strict";
import test from "node:test";
import shared from "../dist/index.js";
import vectors from "./credential-vectors.json" with { type: "json" };

const {
  canonicalCredential,
  credentialCommitment,
  makeCredentialSalt,
  deploymentManifest,
  canTransitionTransaction,
} = shared;

for (const vector of vectors) {
  test(`canonical credential: ${vector.name}`, () => {
    assert.equal(canonicalCredential(vector.payload), vector.canonical);
    assert.equal(credentialCommitment(vector.payload), vector.commitment);
    assert.equal(
      credentialCommitment(
        Object.fromEntries(Object.entries(vector.payload).reverse()),
      ),
      vector.commitment,
    );
  });
}

test("changes to the salt and array order change the credential commitment", () => {
  const { payload, commitment } = vectors[0];
  const salt = makeCredentialSalt();
  assert.match(salt, /^0x[0-9a-f]{64}$/);
  assert.notEqual(credentialCommitment({ ...payload, salt }), commitment);
  assert.notEqual(
    credentialCommitment({
      ...payload,
      claims: {
        ...payload.claims,
        skills: [...payload.claims.skills].reverse(),
      },
    }),
    commitment,
  );
});

test("invalid or ambiguous credential data is rejected before hashing", () => {
  const { payload } = vectors[0];
  const attempts = [
    { ...payload, expiresAt: undefined },
    { ...payload, expiresAt: "2026-11-15T09:00:00.001Z" },
    { ...payload, expiresAt: "2026-11-14T09:00:00.000Z" },
    { ...payload, schema: { ...payload.schema, version: 0x100000000 } },
    { ...payload, claims: { ...payload.claims, title: "\uD800" } },
    { ...payload, claims: { ...payload.claims, gradeOrScore: 95 } },
    { ...payload, unrecognized: true },
  ];
  for (const attempt of attempts)
    assert.throws(() => credentialCommitment(attempt));
});

test("deployment manifests reject mismatched networks and unusable registry addresses", () => {
  const registry = (byte) => ({
    address: `0x${byte.repeat(20)}`,
    deploymentBlock: 5,
  });
  const manifest = {
    manifestVersion: 1,
    network: "sepolia",
    chainId: 11155111,
    confirmations: 3,
    registries: {
      issuer: registry("11"),
      schema: registry("22"),
      credential: registry("33"),
    },
  };
  assert.equal(deploymentManifest.parse(manifest).chainId, 11155111);
  assert.equal(
    deploymentManifest.safeParse({ ...manifest, chainId: 31337 }).success,
    false,
  );
  assert.equal(
    deploymentManifest.safeParse({ ...manifest, confirmations: 0 }).success,
    false,
  );
  assert.equal(
    deploymentManifest.safeParse({
      ...manifest,
      registries: { ...manifest.registries, credential: registry("00") },
    }).success,
    false,
  );
  assert.equal(
    deploymentManifest.safeParse({
      ...manifest,
      registries: { ...manifest.registries, credential: registry("11") },
    }).success,
    false,
  );
});

test("a timeout never confirms or reverts an intent and reorgs reopen observations", () => {
  assert.equal(canTransitionTransaction("SUBMITTED", "UNRESOLVED"), true);
  assert.equal(canTransitionTransaction("SUBMITTED", "CONFIRMED"), false);
  assert.equal(canTransitionTransaction("UNRESOLVED", "CONFIRMING"), true);
  assert.equal(canTransitionTransaction("UNRESOLVED", "CONFIRMED"), false);
  assert.equal(canTransitionTransaction("CONFIRMING", "CONFIRMED"), true);
  assert.equal(canTransitionTransaction("CONFIRMED", "UNRESOLVED"), true);
  assert.equal(canTransitionTransaction("REVERTED", "UNRESOLVED"), true);
  assert.equal(canTransitionTransaction("CANCELLED", "SUBMITTED"), false);
});
