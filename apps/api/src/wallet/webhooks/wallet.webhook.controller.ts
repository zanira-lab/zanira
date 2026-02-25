import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { WalletWebhookService } from "./wallet.webhook.service";

@Controller("/webhooks/wallet")
export class WalletWebhookController {
  constructor(private readonly svc: WalletWebhookService) {}

  @Post("/provider")
  @HttpCode(200)
  async providerWebhook(
    @Req() req: Request,
    @Headers() headers: Record<string, string>,
    @Body() body: unknown
  ) {
    // body should be raw JSON, but Nest may parse; provider-specific adapters can re-stringify if needed
    const out = await this.svc.handleProviderWebhook({
      headers,
      payload: body,
      ip: req.ip ?? "",
      ua: req.headers["user-agent"] ?? "",
    });

    // Always return 200 to providers unless you want retries.
    // We still record FAILED/IGNORED internally.
    return { ok: true, status: out.status };
  }
}