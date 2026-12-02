import { getAddress, ZeroAddress } from "ethers";
import { z } from "zod";

export const chainIds = { local: 31337, sepolia: 11155111 } as const;
const positiveInteger = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const address = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/)
  .transform((value, context) => {
    try {
      const normalized = getAddress(value);
      if (normalized !== ZeroAddress) return normalized;
    } catch {
      // Report malformed addresses and the zero address as validation errors.
    }
    context.addIssue({
      code: "custom",
      message: "Expected a nonzero EVM address",
    });
    return z.NEVER;
  });
const registry = z.strictObject({
  address,
  deploymentBlock: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export const deploymentManifest = z
  .strictObject({
    manifestVersion: z.literal(1),
    network: z.enum(["local", "sepolia"]),
    chainId: positiveInteger,
    confirmations: positiveInteger,
    registries: z.strictObject({
      issuer: registry,
      schema: registry,
      credential: registry,
    }),
  })
  .superRefine((config, context) => {
    if (chainIds[config.network] !== config.chainId) {
      context.addIssue({
        code: "custom",
        path: ["chainId"],
        message: "Chain ID does not match the selected network",
      });
    }
    if (
      new Set(Object.values(config.registries).map((entry) => entry.address))
        .size !== 3
    ) {
      context.addIssue({
        code: "custom",
        path: ["registries"],
        message: "Registry addresses must be distinct",
      });
    }
  });

export type DeploymentManifest = z.infer<typeof deploymentManifest>;
