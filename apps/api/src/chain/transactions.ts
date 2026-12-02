import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  Post,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Matches } from "class-validator";
import { authenticatedAccount } from "../account-access";
import { intentView, ownedIntent } from "./intents";
import { ChainIntent } from "./records";
import { ChainService, transactionKey } from "./service";

class HashInput {
  @Matches(/^0x[0-9a-fA-F]{64}$/)
  hash!: string;
}

@Controller("chain/intents")
export class ChainTransactionsController {
  constructor(
    private readonly jwt: JwtService,
    private readonly service: ChainService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async history(@Headers("authorization") auth?: string) {
    const account = await authenticatedAccount(this.jwt, auth);
    const chain = this.service.configured();
    const records = await ChainIntent.find({
      network: chain.key,
      actor: account._id,
    })
      .sort({ createdAt: -1 })
      .limit(30);
    return {
      intents: records.map((record) =>
        intentView(record, chain.manifest.chainId),
      ),
    };
  }

  @Post(":id/submitted")
  @Header("Cache-Control", "no-store")
  async submit(
    @Param("id") id: string,
    @Body() input: HashInput,
    @Headers("authorization") auth?: string,
  ) {
    const account = await authenticatedAccount(this.jwt, auth);
    const record = await ownedIntent(this.service, id, account._id);
    const chain = await this.service.ready();
    if (record.state === "CONFIRMED")
      return intentView(record, chain.manifest.chainId);
    const transaction = await chain.provider.getTransaction(input.hash);
    if (!transaction)
      throw new ConflictException(
        "The transaction is not visible yet. The indexer will check as blocks confirm.",
      );
    if (
      !transaction.to ||
      (transaction.blockNumber !== null &&
        transaction.blockNumber < record.firstPossibleBlock) ||
      Number(transaction.chainId) !== chain.manifest.chainId ||
      transaction.value !== 0n ||
      transactionKey(transaction.from, transaction.to, transaction.data) !==
        record.callKey
    ) {
      throw new BadRequestException(
        "Transaction does not match the prepared action.",
      );
    }
    const updated = await ChainIntent.findOneAndUpdate(
      {
        _id: record._id,
        state: {
          $in: ["AWAITING_SIGNATURE", "SUBMITTED", "CONFIRMING", "UNRESOLVED"],
        },
      },
      {
        $set: {
          candidateHash: transaction.hash,
          nonce: transaction.nonce,
          state: "SUBMITTED",
        },
      },
      { returnDocument: "after" },
    );
    return intentView(
      updated ?? (await ownedIntent(this.service, id, account._id)),
      chain.manifest.chainId,
    );
  }
}
