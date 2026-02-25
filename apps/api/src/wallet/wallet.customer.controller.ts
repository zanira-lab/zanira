// apps/api/src/wallet/wallet.customer.controller.ts
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";

import { SessionGuard } from "../security/guards/session.guard";
import { WalletService } from "./wallet.service";
import {
  P2PBodyZ,
  WithdrawRequestBodyZ,
} from "./wallet.schemas";
import { auditFromReq, getCustomerId } from "./wallet.http";

function clampInt(n: unknown, min: number, max: number) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

@Controller("customer/wallet")
@UseGuards(SessionGuard)
export class WalletCustomerController {
  constructor(private readonly wallet: WalletService) {}

  @Get("me")
  async me(@Req() req: Request) {
    const customerId = getCustomerId(req as any);
    return this.wallet.account(auditFromReq(req as any, "customer"), customerId);
  }

  @Get("ledger")
  async ledger(
    @Req() req: Request,
    @Query("limit") limit?: string,
    @Query("before") before?: string,
  ) {
    const customerId = getCustomerId(req as any);
    return this.wallet.ledger(auditFromReq(req as any, "customer"), customerId, {
      limit: clampInt(limit, 1, 200),
      before: before ? String(before) : undefined,
    });
  }

  @Get("withdrawals")
  async withdrawals(@Req() req: Request, @Query("limit") limit?: string) {
    const customerId = getCustomerId(req as any);
    return this.wallet.withdrawals(
      auditFromReq(req as any, "customer"),
      customerId,
      clampInt(limit, 1, 100),
    );
  }

  @Post("p2p")
  @HttpCode(200)
  async p2p(@Req() req: Request, @Body() body: any) {
    const customerId = getCustomerId(req as any);
    const parsed = P2PBodyZ.parse(body);
    const txnId = await this.wallet.p2pTransfer(auditFromReq(req as any, "customer"), {
      idemKey: parsed.idemKey,
      senderId: customerId,
      receiverId: parsed.receiverCustomerId,
      amountMinor: parsed.amountMinor,
      memo: parsed.memo,
    });
    return { txnId };
  }

  @Post("withdraw")
  @HttpCode(200)
  async withdraw(@Req() req: Request, @Body() body: any) {
    const customerId = getCustomerId(req as any);
    const parsed = WithdrawRequestBodyZ.parse(body);
    const txnId = await this.wallet.withdrawRequest(auditFromReq(req as any, "customer"), {
      idemKey: parsed.idemKey,
      customerId,
      amountMinor: parsed.amountMinor,
    });
    return { txnId };
  }
}
