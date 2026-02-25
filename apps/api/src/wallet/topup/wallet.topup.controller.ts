import { Body, Controller, ForbiddenException, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import { z } from "zod";

import { SessionGuard } from "../../security/guards/session.guard";
import type { AuthedRequest } from "../../security/http/authed-request";
import { WalletTopupService } from "./wallet.topup.service";

const CreateIntentSchema = z.object({
  amountMinor: z.string().min(1),
  provider: z.string().min(1).default("TEST"),
  clientRef: z.string().min(0).max(140).optional(),
  idemKey: z.string().min(16).max(200), // enforce same “invalid idem” rule
});
type CreateIntentBody = z.infer<typeof CreateIntentSchema>;

@Controller("/wallet/topup")
@UseGuards(SessionGuard)
export class WalletTopupController {
  constructor(private readonly svc: WalletTopupService) {}

  @Post("/intent")
  @HttpCode(200)
  async createIntent(@Req() req: AuthedRequest, @Body() body: unknown) {
    const parsed = CreateIntentSchema.parse(body) as CreateIntentBody;

    const auth = req.auth;
    if (!auth?.userId) {
      // SessionGuard should prevent this, but keep it defensive
      throw new ForbiddenException("missing auth");
    }
    if (auth.userType !== "customer") {
      throw new ForbiddenException("customer only");
    }

    const intentId = await this.svc.createIntent({
      customerId: auth.userId,
      idemKey: parsed.idemKey,
      amountMinor: parsed.amountMinor,
      provider: parsed.provider,
      clientRef: parsed.clientRef ?? "",
    });

    return { intentId };
  }
}