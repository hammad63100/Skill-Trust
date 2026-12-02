import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Post,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Matches } from "class-validator";
import { getAddress, verifyMessage, ZeroAddress } from "ethers";
import { authenticatedAccount } from "../account-access";
import { CONFIG, type AppConfig } from "../config";
import { opaqueId, WalletChallenge, WalletLink } from "./records";
import { ChainService } from "./service";

class AddressInput {
  @Matches(/^0x[0-9a-fA-F]{40}$/)
  address!: string;
}

class SignatureInput {
  @Matches(/^[0-9a-f]{24}$/)
  challengeId!: string;

  @Matches(/^0x[0-9a-fA-F]{128,130}$/)
  signature!: string;
}

@Controller("chain/wallet")
export class ChainWalletController {
  constructor(
    private readonly jwt: JwtService,
    private readonly service: ChainService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async current(@Headers("authorization") auth?: string) {
    const account = await authenticatedAccount(this.jwt, auth);
    const chain = this.service.chain;
    if (!chain) return { enabled: false, wallet: null, chainId: null };
    const chainId = chain.manifest.chainId;
    const wallet = await WalletLink.findOne({ account: account._id, chainId });
    return { enabled: true, wallet: wallet?.address ?? null, chainId };
  }

  @Post("challenge")
  @Header("Cache-Control", "no-store")
  async challenge(
    @Body() input: AddressInput,
    @Headers("authorization") auth?: string,
  ) {
    const account = await authenticatedAccount(this.jwt, auth);
    const chainId = this.service.configured().manifest.chainId;
    let address: string;
    try {
      address = getAddress(input.address);
    } catch {
      throw new BadRequestException("Invalid wallet address.");
    }
    if (address === ZeroAddress)
      throw new BadRequestException("Invalid wallet address.");
    if (
      await WalletLink.exists({
        account: account._id,
        chainId,
        address: { $ne: address },
      })
    ) {
      throw new ConflictException(
        "This account already has a linked wallet on this network.",
      );
    }
    const now = Date.now();
    const expires = new Date(now + 5 * 60_000);
    const message = [
      `${new URL(this.config.origin).host} wants you to sign in with your Ethereum account:`,
      address,
      "",
      "Verify wallet ownership for your signed-in Skill Trust account.",
      "",
      `URI: ${this.config.origin}`,
      "Version: 1",
      `Chain ID: ${chainId}`,
      `Nonce: ${opaqueId().slice(2)}`,
      `Issued At: ${new Date(now).toISOString()}`,
      `Expiration Time: ${expires.toISOString()}`,
      `Request ID: ${account.id}`,
    ].join("\n");
    const challenge = await WalletChallenge.create({
      account: account._id,
      chainId,
      address,
      message,
      expires,
    });
    return { challengeId: challenge.id, message };
  }

  @Post("verify")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async verify(
    @Body() input: SignatureInput,
    @Headers("authorization") auth?: string,
  ) {
    const account = await authenticatedAccount(this.jwt, auth);
    const chainId = this.service.configured().manifest.chainId;
    const filter = {
      _id: input.challengeId,
      account: account._id,
      chainId,
      expires: { $gt: new Date() },
    };
    const challenge = await WalletChallenge.findOne(filter);
    if (!challenge)
      throw new BadRequestException("Wallet challenge was used or expired.");
    let signer: string;
    try {
      signer = verifyMessage(challenge.message, input.signature);
    } catch {
      throw new BadRequestException("Invalid wallet signature.");
    }
    if (signer !== challenge.address)
      throw new BadRequestException(
        "Signature does not match the requested wallet.",
      );
    if (
      !(await WalletChallenge.findOneAndDelete({
        ...filter,
        expires: { $gt: new Date() },
      }))
    ) {
      throw new BadRequestException("Wallet challenge was used or expired.");
    }
    try {
      await WalletLink.updateOne(
        { account: account._id, chainId, address: signer },
        { $setOnInsert: { address: signer } },
        { upsert: true },
      );
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      if (
        !(await WalletLink.exists({
          account: account._id,
          chainId,
          address: signer,
        }))
      ) {
        throw new ConflictException(
          "The account or wallet already has a different link.",
        );
      }
    }
    return { wallet: signer, chainId };
  }
}
