import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";
import { BrowserProvider, id, ZeroHash } from "ethers";
import { network } from "hardhat";
import solc from "solc";
import { deployRegistries } from "../scripts/registries.mjs";

test("the explorer source bundle reproduces the deployment bytecode", () => {
  const bundle = readFileSync(
    new URL("../dist/verification-input.json", import.meta.url),
    "utf8",
  );
  const output = JSON.parse(solc.compile(bundle));
  assert.deepEqual(
    (output.errors ?? []).filter((entry) => entry.severity === "error"),
    [],
  );
  for (const name of [
    "IssuerRegistry",
    "SchemaRegistry",
    "CredentialRegistry",
  ]) {
    const artifact = JSON.parse(
      readFileSync(new URL(`../dist/${name}.json`, import.meta.url), "utf8"),
    );
    assert.equal(
      `0x${output.contracts[`contracts/${name}.sol`][name].evm.bytecode.object}`,
      artifact.bytecode,
    );
  }
});

test("registry roles, duplicate protection, schema versions and revocation", async (t) => {
  const connection = await network.connect("localNode");
  const provider = new BrowserProvider(connection.provider, undefined, {
    cacheTimeout: -1,
  });
  t.after(async () => {
    provider.destroy();
    await connection.close();
  });
  const [platform, institution, issuer, outsider, recovery] = await Promise.all(
    [0, 1, 2, 3, 4].map((i) => provider.getSigner(i)),
  );
  const {
    issuer: authorization,
    schema,
    credential,
  } = await deployRegistries(platform, platform.address, recovery.address);
  const institutions = authorization.contract;
  const schemas = schema.contract;
  const credentials = credential.contract;
  const org = id("institution");
  const otherOrg = id("different institution");
  const schemaId = id("course");
  const credentialId = id("credential");
  const commitment = id("commitment");
  const issueArguments = [credentialId, commitment, org, schemaId, 1, 0];
  const apply = async (transaction) => (await transaction).wait();
  const denial = (call) => assert.rejects(call, { code: "CALL_EXCEPTION" });

  await denial(() =>
    institutions
      .connect(outsider)
      .registerInstitution.staticCall(org, institution.address),
  );
  await apply(institutions.registerInstitution(org, institution.address));
  await apply(institutions.registerInstitution(otherOrg, outsider.address));
  await denial(() =>
    institutions
      .connect(outsider)
      .setIssuerPermissions.staticCall(org, issuer.address, 3),
  );
  await apply(
    institutions
      .connect(institution)
      .setIssuerPermissions(org, issuer.address, 3),
  );
  await denial(() =>
    credentials.connect(issuer).issueCredential.staticCall(...issueArguments),
  );
  await denial(() =>
    schemas
      .connect(institution)
      .registerSchema.staticCall(otherOrg, schemaId, 1, id("wrong org")),
  );
  await apply(
    schemas
      .connect(institution)
      .registerSchema(org, schemaId, 1, id("schema 1")),
  );
  await apply(
    schemas
      .connect(institution)
      .registerSchema(org, schemaId, 2, id("schema 2")),
  );
  await denial(() =>
    schemas
      .connect(institution)
      .registerSchema.staticCall(org, schemaId, 1, id("overwrite")),
  );
  assert.equal(
    await schemas.schemaCommitment(org, schemaId, 1),
    id("schema 1"),
  );
  await denial(() =>
    credentials.connect(outsider).issueCredential.staticCall(...issueArguments),
  );
  await denial(() =>
    credentials
      .connect(issuer)
      .issueCredential.staticCall(...issueArguments.slice(0, 5), 1),
  );
  await apply(credentials.connect(issuer).issueCredential(...issueArguments));
  await denial(() =>
    credentials.connect(issuer).issueCredential.staticCall(...issueArguments),
  );
  await denial(() =>
    credentials
      .connect(issuer)
      .issueCredential.staticCall(
        id("duplicate commitment"),
        ...issueArguments.slice(1),
      ),
  );
  assert.equal(
    (await credentials.getCredential(id("missing"))).commitment,
    ZeroHash,
  );
  const historical = await credentials.getCredential(credentialId);
  assert.equal(historical.issuer, issuer.address);
  assert.equal(historical.schemaVersion, 1n);
  assert.ok(historical.anchoredAt > 0n);
  await denial(() =>
    credentials.connect(outsider).revokeCredential.staticCall(credentialId),
  );
  await apply(
    credentials
      .connect(issuer)
      .issueCredential(
        id("issuer revocation"),
        id("issuer revocation commitment"),
        org,
        schemaId,
        1,
        0,
      ),
  );
  await apply(
    credentials.connect(issuer).revokeCredential(id("issuer revocation")),
  );
  await apply(
    credentials
      .connect(issuer)
      .issueCredential(
        id("recovery"),
        id("recovery commitment"),
        org,
        schemaId,
        2,
        0,
      ),
  );
  await apply(
    institutions
      .connect(institution)
      .setIssuerPermissions(org, issuer.address, 0),
  );
  assert.equal(await institutions.canIssue(org, issuer.address), false);
  await denial(() =>
    credentials
      .connect(issuer)
      .issueCredential.staticCall(
        id("removed"),
        id("removed commitment"),
        org,
        schemaId,
        1,
        0,
      ),
  );
  await apply(
    institutions
      .connect(institution)
      .setIssuerPermissions(org, issuer.address, 3),
  );
  await denial(() =>
    credentials.connect(outsider).setIssuancePaused.staticCall(true),
  );
  await apply(credentials.setIssuancePaused(true));
  await denial(() =>
    credentials
      .connect(issuer)
      .issueCredential.staticCall(
        id("paused"),
        id("paused commitment"),
        org,
        schemaId,
        1,
        0,
      ),
  );
  await apply(credentials.connect(recovery).revokeCredential(id("recovery")));
  await apply(credentials.setIssuancePaused(false));
  await apply(institutions.suspendInstitution(org));
  assert.equal(await institutions.canIssue(org, issuer.address), false);
  await denial(() =>
    credentials.connect(issuer).revokeCredential.staticCall(credentialId),
  );
  await apply(credentials.connect(institution).revokeCredential(credentialId));
  await denial(() =>
    credentials.connect(institution).revokeCredential.staticCall(credentialId),
  );
  const revoked = await credentials.getCredential(credentialId);
  assert.equal(revoked.commitment, historical.commitment);
  assert.equal(revoked.issuer, historical.issuer);
  assert.ok(revoked.revokedAt > 0n);
});
