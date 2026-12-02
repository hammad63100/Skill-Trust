import { connection } from "mongoose";
import { createApp } from "./app";
import { loadConfig } from "./config";

async function bootstrap() {
  const config = loadConfig();
  const app = await createApp(config);
  await app.listen(config.port, config.bindHost);
}

bootstrap().catch(async (error: unknown) => {
  const kind = error instanceof Error ? error.name : "UnknownError";
  console.error(
    `Skill Trust API startup failed (${kind}). Check environment variables and MongoDB availability.`,
  );
  await connection.close().catch(() => undefined);
  process.exitCode = 1;
});
