import { createTransport } from "nodemailer";
import type { AppConfig } from "./config";

export function mailTransport(config: AppConfig, timeout: number) {
  const secure = config.smtpPort === 465;
  return createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure,
    requireTLS: !secure && Boolean(config.smtpRequireTls || config.smtpAuth),
    auth: config.smtpAuth,
    connectionTimeout: timeout,
    socketTimeout: timeout * 2,
  });
}
