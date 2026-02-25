// apps/api/src/wallet/wallet.admin.controller.ts
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";

import { SessionGuard } from "../security/guards/session.guard";
import { WalletService } from "./wallet.service";
import {
  P2PReverseBodyZ,
  WithdrawApproveBodyZ,
  WithdrawRejectBodyZ,
} from "./wallet.schemas";
import { assertAdmin, auditFromReq } from "./wallet.http";

const SetFlagsBodyZ = z.object({
  ownerId: z.string().trim().min(2).max(80),
  freeze: z.boolean().optional(),
  earnBlocked: z.boolean().optional(),
  withdrawBlocked: z.boolean().optional(),
  suspicious: z.boolean().optional(),
  reason: z.string().trim().min(3).max(200),
});

function clampInt(n: unknown, min: number, max: number) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

@Controller("admin/wallet")
@UseGuards(SessionGuard)
export class WalletAdminController {
  constructor(private readonly wallet: WalletService) {}

  @Get("accounts/:ownerId")
  async account(@Req() req: Request, @Param("ownerId") ownerId: string) {
    assertAdmin(req as any);
    return this.wallet.account(auditFromReq(req as any, "admin"), String(ownerId));
  }

  @Get("accounts/:ownerId/ledger")
  async accountLedger(
    @Req() req: Request,
    @Param("ownerId") ownerId: string,
    @Query("limit") limit?: string,
    @Query("before") before?: string,
  ) {
    assertAdmin(req as any);
    return this.wallet.ledger(auditFromReq(req as any, "admin"), String(ownerId), {
      limit: clampInt(limit, 1, 200),
      before: before ? String(before) : undefined,
    });
  }

  @Get("provider-events/:provider")
  async providerEvents(
    @Req() req: Request,
    @Param("provider") provider: string,
    @Query("limit") limit?: string,
  ) {
    assertAdmin(req as any);
    // If you want this to return rows, wire it through WalletRepo.listProviderEvents().
    // Keeping a stub endpoint avoids breaking routes while you finalize ops UI.
    return { provider: provider.toUpperCase(), limit: clampInt(limit, 1, 200) };
  }

  @Post("withdrawals/approve")
  @HttpCode(200)
  async approve(@Req() req: Request, @Body() body: any) {
    assertAdmin(req as any);
    const parsed = WithdrawApproveBodyZ.parse(body);
    const customerId = String((body?.customerId ?? "").trim());
    if (!customerId) throw new BadRequestException("customerId required");
    const txnId = await this.wallet.withdrawApprove(auditFromReq(req as any, "admin"), {
      customerId,
      withdrawalId: parsed.withdrawalId,
      payoutRef: parsed.payoutRef,
    });
    return { txnId };
  }

  @Post("withdrawals/reject")
  @HttpCode(200)
  async reject(@Req() req: Request, @Body() body: any) {
    assertAdmin(req as any);
    const parsed = WithdrawRejectBodyZ.parse(body);
    const customerId = String((body?.customerId ?? "").trim());
    if (!customerId) throw new BadRequestException("customerId required");
    const txnId = await this.wallet.withdrawReject(auditFromReq(req as any, "admin"), {
      customerId,
      withdrawalId: parsed.withdrawalId,
      reason: parsed.reason,
    });
    return { txnId };
  }

  @Post("p2p/reverse")
  @HttpCode(200)
  async reverseP2P(@Req() req: Request, @Body() body: any) {
    assertAdmin(req as any);
    const parsed = P2PReverseBodyZ.parse(body);
    const txnId = await this.wallet.p2pReverse(auditFromReq(req as any, "admin"), {
      idemKey: parsed.idemKey,
      originalTxnId: parsed.originalTxnId,
      reason: parsed.reason,
    });
    return { txnId };
  }

  @Patch("accounts/flags")
  @HttpCode(200)
  async setFlags(@Req() req: Request, @Body() body: any) {
    assertAdmin(req as any);
    const parsed = SetFlagsBodyZ.parse(body);
    const account = await this.wallet.setAccountFlags(auditFromReq(req as any, "admin"), parsed);
    return { account };
  }
}
