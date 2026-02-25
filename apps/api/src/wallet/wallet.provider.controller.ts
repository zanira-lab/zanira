// apps/api/src/wallet/wallet.provider.controller.ts
import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
} from "@nestjs/common";

import type { AuthedRequest } from "../security/http/authed-request";
import { WalletService } from "./wallet.service";
import { ProviderEventIngestBodyZ } from "./wallet.schemas";
import { auditFromReq } from "./wallet.http";

/**
 * Provider Webhook Ingest
 *
 * Security notes:
 * - Verify provider signature before setting verified=true (HMAC/Ed25519 etc).
 * - Persist provider_event first (idempotent), then confirm (idempotent).
 */
@Controller("wallet/provider")
export class WalletProviderController {
  constructor(private readonly wallet: WalletService) {}

  @Post(":provider/events")
  @HttpCode(200)
  async ingest(
    @Req() req: AuthedRequest,
    @Param("provider") provider: string,
    @Body() body: any,
    @Headers("x-event-id") xEventId: string, // keep non-optional for TS; may be undefined at runtime
  ) {
    const parsed = ProviderEventIngestBodyZ.parse({
      ...body,
      eventId: body?.eventId ?? xEventId,
    });

    if (!parsed.eventId) {
      throw new BadRequestException("eventId required (body.eventId or x-event-id)");
    }

    const eventRowId = await this.wallet.ingestProviderEvent(auditFromReq(req as any, "system"), {
      provider,
      eventId: parsed.eventId,
      eventType: parsed.eventType,
      verified: parsed.verified,
      verificationErr: parsed.verificationErr,
      headersJson: parsed.headersJson,
      payloadJson: parsed.payloadJson,
      ownerId: parsed.ownerId,
      amountMinor: parsed.amountMinor,
      externalRef: parsed.externalRef,
    });

    let txnId: string | null = null;
    if (parsed.verified) {
      try {
        txnId = await this.wallet.confirmProviderEvent(auditFromReq(req as any, "system"), {
          provider,
          eventId: parsed.eventId,
          eventType: parsed.eventType,
        });
      } catch {
        // Do not fail webhook delivery.
      }
    }

    return { eventRowId, txnId };
  }

  @Post(":provider/confirm/:eventId")
  @HttpCode(200)
  async confirm(
    @Req() req: AuthedRequest,
    @Param("provider") provider: string,
    @Param("eventId") eventId: string,
    @Body() body: any,
  ) {
    const eventType = String(body?.eventType || "").trim();
    if (!eventType) throw new BadRequestException("eventType required");

    const txnId = await this.wallet.confirmProviderEvent(auditFromReq(req as any, "system"), {
      provider,
      eventId,
      eventType,
    });

    return { txnId };
  }
}