import { disconnect } from "mongoose";
import { createApp } from "./app";
import { loadConfig } from "./config";

async function start() {
  const config = loadConfig();
  if (!config.chain)
    throw new Error(
      "Set CHAIN_RPC_URL and CHAIN_DEPLOYMENT_MANIFEST to run the worker.",
    );
  const app = await createApp({
    ...config,
    chain: { ...config.chain, worker: true },
  });
  await app.init();
  async function shutdown() {
    await app.close();
    await disconnect();
  }
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

start().catch(async () => {
  console.error(
    "The Skill Trust chain worker could not start. Check the chain and database configuration.",
  );
  await disconnect().catch(() => undefined);
  process.exitCode = 1;
});
