import {
  Inject,
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  Contract,
  FetchRequest,
  id,
  JsonRpcProvider,
  type Interface,
} from "ethers";
import { deploymentManifest } from "@skill-trust/shared";
import { CONFIG, type AppConfig } from "../config";
import { credentialAbi, issuerAbi, schemaAbi } from "./abi";

export function transactionKey(from: string, to: string, data: string) {
  return id(`${from.toLowerCase()}:${to.toLowerCase()}:${data.toLowerCase()}`);
}

function loadChain(config: AppConfig) {
  if (!config.chain) return;
  const manifest = deploymentManifest.parse(
    JSON.parse(
      readFileSync(
        resolve(__dirname, "../../../..", config.chain.manifest),
        "utf8",
      ),
    ),
  );
  const request = new FetchRequest(config.chain.rpc);
  request.timeout = 5000;
  const provider = new JsonRpcProvider(request, undefined, {
    cacheTimeout: -1,
  });
  const { issuer, schema, credential } = manifest.registries;
  return {
    manifest,
    provider,
    key: `${manifest.chainId}:${credential.address.toLowerCase()}`,
    firstBlock: Math.min(
      issuer.deploymentBlock,
      schema.deploymentBlock,
      credential.deploymentBlock,
    ),
    issuer: new Contract(issuer.address, issuerAbi, provider),
    schema: new Contract(schema.address, schemaAbi, provider),
    credential: new Contract(credential.address, credentialAbi, provider),
  };
}

@Injectable()
export class ChainService implements OnModuleDestroy {
  readonly chain;
  constructor(@Inject(CONFIG) config: AppConfig) {
    this.chain = loadChain(config);
  }

  configured() {
    if (!this.chain)
      throw new ServiceUnavailableException(
        "Blockchain issuance is not configured.",
      );
    return this.chain;
  }

  async ready() {
    const chain = this.configured();
    try {
      if (
        Number((await chain.provider.getNetwork()).chainId) !==
        chain.manifest.chainId
      )
        throw new Error("Wrong network");
    } catch {
      throw new ServiceUnavailableException(
        "The configured blockchain network is unavailable.",
      );
    }
    return chain;
  }

  async confirmedHead() {
    const chain = await this.ready();
    try {
      const block =
        (await chain.provider.getBlockNumber()) -
        chain.manifest.confirmations +
        1;
      if (block < chain.firstBlock) throw new Error("Confirmations pending");
      const matches = await Promise.all(
        Object.values(chain.manifest.registries).map(
          async (registry) =>
            (await chain.provider.getCode(registry.address, block)) !== "0x",
        ),
      );
      if (!matches.every(Boolean)) throw new Error("Registry unavailable");
      return { ...chain, block };
    } catch {
      throw new ServiceUnavailableException(
        "Confirmed registry state is unavailable.",
      );
    }
  }

  onModuleDestroy() {
    this.chain?.provider.destroy();
  }
}

export function eventTopic(abi: Interface, event: string) {
  const fragment = abi.getEvent(event);
  if (!fragment) throw new Error("Unknown registry event");
  return fragment.topicHash;
}
