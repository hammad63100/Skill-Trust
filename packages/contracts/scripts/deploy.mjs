import console from "node:console";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { getAddress, JsonRpcProvider, Wallet } from "ethers";
import { deployRegistries } from "./registries.mjs";

const url = process.env.CHAIN_RPC_URL ?? "http://127.0.0.1:8545";
const provider = new JsonRpcProvider(url);
try {
  const chainId = Number((await provider.getNetwork()).chainId);
  const network =
    chainId === 31337 ? "local" : chainId === 11155111 ? "sepolia" : undefined;
  if (!network)
    throw new Error("Deployment supports local Hardhat and Sepolia only.");
  const confirmations = Number(
    process.env.CHAIN_CONFIRMATIONS ?? (network === "local" ? 1 : NaN),
  );
  if (!Number.isSafeInteger(confirmations) || confirmations < 1)
    throw new Error("Configure a positive CHAIN_CONFIRMATIONS value.");
  const key = process.env.CHAIN_DEPLOYER_KEY;
  if (
    network === "sepolia" &&
    (!key ||
      !process.env.CHAIN_PLATFORM_WALLET ||
      !process.env.CHAIN_RECOVERY_WALLET)
  ) {
    throw new Error(
      "Set a deployer key and explicit platform and recovery wallets for Sepolia.",
    );
  }
  const signer = key ? new Wallet(key, provider) : await provider.getSigner(0);
  const administrator = getAddress(
    process.env.CHAIN_PLATFORM_WALLET ?? (await signer.getAddress()),
  );
  const recovery = getAddress(
    process.env.CHAIN_RECOVERY_WALLET ?? administrator,
  );
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const destination = resolve(
    root,
    process.env.CHAIN_DEPLOYMENT_MANIFEST ??
      `packages/contracts/deployments/${network}.json`,
  );
  if (existsSync(destination))
    throw new Error(
      "The deployment manifest already exists. Choose a new path.",
    );
  const deployed = await deployRegistries(signer, administrator, recovery);
  const registries = Object.fromEntries(
    Object.entries(deployed).map(([name, { address, deploymentBlock }]) => [
      name,
      { address, deploymentBlock },
    ]),
  );
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(
    destination,
    JSON.stringify(
      { manifestVersion: 1, network, chainId, confirmations, registries },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  console.log(`Deployment manifest written to ${destination}.`);
} finally {
  provider.destroy();
}
