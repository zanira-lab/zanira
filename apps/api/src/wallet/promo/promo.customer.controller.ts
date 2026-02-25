import { Body, Controller, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { SessionGuard } from "../../security/guards/session.guard";
import { WalletPromoService } from "./promo.service";

const RedeemBody = z.object({
  idem: z.string().min(16).max(80),
  code: z.string().min(1).max(32),
  orderId: z.string().max(140).optional(),
  orderTotalMinor: z.string().regex(/^\d+$/).max(30).optional(),
  isFirstOrder: z.boolean().optional(),
});

@Controller("/customer/wallet/promo")
export class WalletPromoCustomerController {
  constructor(private readonly svc: WalletPromoService) {}

  @UseGuards(SessionGuard)
  @Post("/redeem")
  @HttpCode(200)
  async redeem(@Req() req: Request, @Body() body: any) {
    const b = RedeemBody.parse(body);
    const customerId = (req as any).auth?.customerId || (req as any).auth?.userId;
    if (!customerId) throw new Error("unauthorized");
    return this.svc.redeem({
      idem: b.idem,
      customerId,
      code: b.code,
      orderId: b.orderId ?? null,
      orderTotalMinor: b.orderTotalMinor ?? null,
      isFirstOrder: b.isFirstOrder ?? null,
    });
  }
}
