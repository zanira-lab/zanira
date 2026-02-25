// apps/api/src/bnpl/payments/bnpl.payments.webhook.controller.ts
import { Controller, HttpCode, Post, Req } from "@nestjs/common";
import type { Request } from "express";

import { BnplPaymentsWebhookService } from "./bnpl.payments.webhook.service";

/**
 * Provider webhook endpoint (provider-agnostic)
 * Route suggestion:
 * POST /api/bnpl/payments/webhook
 *
 * Security:
 * - signature verification (raw body)
 * - constant-time compare inside provider adapter
 * - idempotent by providerEventId
 */
@Controller("bnpl/payments")
export class BnplPaymentsWebhookController {
  constructor(private readonly svc: BnplPaymentsWebhookService) {}

  @Post("webhook")
  @HttpCode(200)
  async webhook(@Req() req: Request) {
    // Must always ACK fast in production to avoid retries storms.
    await this.svc.handleWebhook(req);
    return { ok: true };
  }
}