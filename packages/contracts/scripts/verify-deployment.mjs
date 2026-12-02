import assert from "node:assert/strict";
import console from "node:console";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import {
  Contract,
  getAddress,
  JsonRpcProvider,
  keccak256,
  ZeroAddress,
} from "ethers";

const rpc = process.env.CHAIN_RPC_URL;
const manifestPath = process.env.CHAIN_DEPLOYMENT_MANIFEST;
if (!rpc || !manifestPath)
  throw new Error("Set CHAIN_RPC_URL and CHAIN_DEPLOYMENT_MANIFEST.");
const root = fileURLToPath(new URL("../../../", import.meta.url));
const manifest = JSON.parse(readFileSync(resolve(root, manifestPath), "utf8"));
assert.equal(manifest.manifestVersion, 1);
assert.equal(
  manifest.chainId,
  { local: 31337, sepolia: 11155111 }[manifest.network],
);
assert.ok(
  Number.isSafeInteger(manifest.confirmations) && manifest.confirmations > 0,
);

const provider = new JsonRpcProvider(rpc);
const names = {
  issuer: "IssuerRegistry",
  schema: "SchemaRegistry",
  credential: "CredentialRegistry",
};
const contracts = {};
const addresses = new Set();
try {
  assert.equal((await provider.getNetwork()).chainId, BigInt(manifest.chainId));
  const confirmed =
    (await provider.getBlockNumber()) - manifest.confirmations + 1;
  for (const [key, name] of Object.entries(names)) {
    const registry = manifest.registries[key];
    const address = getAddress(registry.address);
    assert.ok(
      address !== ZeroAddress && !addresses.has(address),
      "Invalid or duplicate registry address",
    );
    addresses.add(address);
    assert.ok(
      Number.isSafeInteger(registry.deploymentBlock) &&
        registry.deploymentBlock > 0 &&
        registry.deploymentBlock <= confirmed,
    );
    const artifact = JSON.parse(
      readFileSync(new URL(`../dist/${name}.json`, import.meta.url), "utf8"),
    );
    const actual = await provider.getCode(address, confirmed);
    const skip = new Set(
      Object.values(artifact.immutableReferences ?? {}).flatMap((items) =>
        items.flatMap(({ start, length }) =>
          Array.from(
            { length: length * 2 },
            (_, index) => start * 2 + 2 + index,
          ),
        ),
      ),
    );
    assert.equal(
      actual.length,
      artifact.runtimeBytecode.length,
      `${name} runtime length`,
    );
    for (let offset = 0; offset < actual.length; offset++) {
      if (!skip.has(offset))
        assert.equal(
          actual[offset],
          artifact.runtimeBytecode[offset],
          `${name} bytecode differs at ${offset}`,
        );
    }
    contracts[key] = new Contract(address, artifact.abi, provider);
    console.log(`${name}: ${address} · runtime ${keccak256(actual)}`);
  }
  assert.equal(
    await contracts.schema.issuerRegistry(),
    await contracts.issuer.getAddress(),
  );
  assert.equal(
    await contracts.credential.issuerRegistry(),
    await contracts.issuer.getAddress(),
  );
  assert.equal(
    await contracts.credential.schemaRegistry(),
    await contracts.schema.getAddress(),
  );
  if (process.env.CHAIN_PLATFORM_WALLET) {
    const issuerRole = await contracts.issuer.PLATFORM_ROLE();
    const pauseRole = await contracts.credential.PAUSE_ROLE();
    assert.equal(
      await contracts.issuer.hasRole(
        issuerRole,
        process.env.CHAIN_PLATFORM_WALLET,
      ),
      true,
    );
    assert.equal(
      await contracts.credential.hasRole(
        pauseRole,
        process.env.CHAIN_PLATFORM_WALLET,
      ),
      true,
    );
  }
  if (process.env.CHAIN_RECOVERY_WALLET) {
    const recovery = await contracts.credential.RECOVERY_ROLE();
    assert.equal(
      await contracts.credential.hasRole(
        recovery,
        process.env.CHAIN_RECOVERY_WALLET,
      ),
      true,
    );
  }
  console.log(
    `Deployment matches the compiled registries on chain ${manifest.chainId}.`,
  );
} finally {
  provider.destroy();
}
