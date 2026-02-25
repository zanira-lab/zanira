import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";

import { SessionGuard } from "../security/guards/session.guard";
import type { AuthedRequest } from "../security/http/authed-request";
import { WalletService } from "./wallet.service";

// ------------------------------------------------------------
// Validation
// ------------------------------------------------------------

const IdemHeaderSchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_\-:.]+$/);

const P2PSchema = z
  .object({
    receiverId: z.string().min(3).max(128), // receiver customerId
    amountMinor: z
      .union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)])
      .transform((v) => BigInt(v)),
    memo: z.string().max(140).optional(),
  })
  .strict();

const WithdrawSchema = z
  .object({
    amountMinor: z
      .union([z.number().int().positive(), z.string().regex(/^\d+$/)])
      .transform((v) => BigInt(v)),
  })
  .strict();

// ------------------------------------------------------------
// Controller
// ------------------------------------------------------------

@Controller("wallet")
@UseGuards(SessionGuard)
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get("health")
  @HttpCode(HttpStatus.OK)
  health() {
    return { ok: true, service: "wallet", ts: new Date().toISOString() };
  }

  /**
   * Customer → Customer P2P transfer
   * Calls WalletService.p2pTransfer(audit, input)
   */
  @Post("p2p")
  @HttpCode(HttpStatus.OK)
  async p2p(
    @Req() req: AuthedRequest,
    @Headers("idempotency-key") idemHeader: string,
    @Body() body: unknown
  ) {
    const idemParsed = IdemHeaderSchema.safeParse((idemHeader ?? "").trim());
    if (!idemParsed.success) {
      throw new BadRequestException("Missing/invalid Idempotency-Key");
    }

    const parsed = P2PSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid payload");
    }

    const auth = req.auth;
    if (!auth?.userId) throw new ForbiddenException("missing auth");
    if (auth.userType !== "customer") throw new ForbiddenException("customer only");

    // Build audit context (structural typing matches AuditCtx)
    const audit = {
      actorType: auth.userType,
      actorId: auth.userId,
      requestId: req.id,
      // ip/ua optional: if your WalletService wants them, you can add reqIp/reqUa later.
    };

    return this.wallet.p2pTransfer(audit, {
      idemKey: idemParsed.data,
      senderId: auth.userId,
      receiverId: parsed.data.receiverId,
      amountMinor: parsed.data.amountMinor,
      memo: (parsed.data.memo ?? "").trim(),
    });
  }

  /**
   * Customer withdrawal request
   * Calls WalletService.withdrawRequest(audit, input)
   */
  @Post("withdraw")
  @HttpCode(HttpStatus.OK)
  async withdraw(
    @Req() req: AuthedRequest,
    @Headers("idempotency-key") idemHeader: string,
    @Body() body: unknown
  ) {
    const idemParsed = IdemHeaderSchema.safeParse((idemHeader ?? "").trim());
    if (!idemParsed.success) {
      throw new BadRequestException("Missing/invalid Idempotency-Key");
    }

    const parsed = WithdrawSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid payload");
    }

    const auth = req.auth;
    if (!auth?.userId) throw new ForbiddenException("missing auth");
    if (auth.userType !== "customer") throw new ForbiddenException("customer only");

    const audit = {
      actorType: auth.userType,
      actorId: auth.userId,
      requestId: req.id,
    };

    return this.wallet.withdrawRequest(audit, {
      idemKey: idemParsed.data,
      customerId: auth.userId,
      amountMinor: parsed.data.amountMinor,
    });
  }
}