// apps/api/src/wallet/rewards/wallet.rewards.internal.controller.ts
import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";

import { SessionGuard } from "../../security/guards/session.guard";
import { WalletRewardsService } from "./wallet.rewards.service";
import {
  InternalOrderDeliveredZ,
  InternalOrderReturnedZ,
} from "../wallet.schemas";
import { auditFromReq } from "../wallet.http";

/**
 * Wallet Rewards Internal Controller (production-ready, high security)
 *
 * Purpose:
 * - Called by internal services (Orders) to notify wallet of state changes
 * - Creates/voids cashback pending rows (no direct wallet credit here)
 *
 * Security:
 * - Protected by SessionGuard (you may replace with InternalServiceGuard later)
 * - Does NOT trust customerId from request session; uses body fields only because
 *   it's an internal hook, but you SHOULD protect this endpoint strongly
 *   (mTLS, internal network, service JWT, API key, etc.)
 *
 * Routes:
 * POST /internal/wallet/rewards/order-delivered
 * POST /internal/wallet/rewards/order-returned
 */
@Controller("internal/wallet/rewards")
@UseGuards(SessionGuard)
export class WalletRewardsInternalController {
  constructor(private readonly rewards: WalletRewardsService) {}

  @Post("order-delivered")
  @HttpCode(200)
  async orderDelivered(@Req() req: Request, @Body() body: any) {
    const parsed = InternalOrderDeliveredZ.parse(body);

    // ✅ FIX: use deliveredAtIso (not deliveredAt)
    const out = await this.rewards.onOrderDelivered(
      auditFromReq(req as any, "system"),
      {
        orderId: parsed.orderId,
        customerId: parsed.customerId,
        deliveredAtIso: parsed.deliveredAtIso,
        orderTotalMinor: parsed.orderTotalMinor,
        vendorId: parsed.vendorId,
      },
    );

    return out;
  }

  @Post("order-returned")
  @HttpCode(200)
  async orderReturned(@Req() req: Request, @Body() body: any) {
    const parsed = InternalOrderReturnedZ.parse(body);

    const out = await this.rewards.onOrderReturned(
      auditFromReq(req as any, "system"),
      {
        orderId: parsed.orderId,
        customerId: parsed.customerId,
        reason: parsed.reason,
      },
    );

    return out;
  }
}