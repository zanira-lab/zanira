// apps/api/src/bnpl/bnpl.controller.ts
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { BnplService } from "./bnpl.service";
import { EligibilityBody, ListPlansQuery, OriginateBody, PayBody } from "./bnpl.schemas";
import { SessionGuard } from "../security/guards/session.guard";

type AuthedReq = Request & {
  user?: { id: string; userType?: string };
  requestId?: string;
};

function mustUserId(req: AuthedReq) {
  const id = req.user?.id;
  if (!id) throw new BadRequestException("missing user");
  return id;
}

function auditFromReq(req: AuthedReq, actorType: "customer" | "vendor" | "admin") {
  return {
    actorType,
    actorId: req.user?.id ?? "unknown",
    requestId: (req as any).requestId ?? String(req.headers["x-request-id"] ?? ""),
    ip: String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? ""),
    ua: String(req.headers["user-agent"] ?? ""),
  };
}

@Controller("bnpl")
export class BnplController {
  constructor(private readonly bnpl: BnplService) {}

  /**
   * Customer plan list (active only by default).
   * Customers cannot edit terms/pricing. :contentReference[oaicite:20]{index=20}
   */
  @Get("plans")
  async listPlans(@Query() q: unknown) {
    const parsed = ListPlansQuery.safeParse(q);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());

    const plans = await this.bnpl.listPlans({
      currency: parsed.data.currency,
      activeOnly: parsed.data.activeOnly,
      limit: parsed.data.limit,
    });

    return { ok: true, plans };
  }

  /**
   * Eligibility check: backend decides what to offer (risk engine hook). :contentReference[oaicite:21]{index=21}
   */
  @UseGuards(SessionGuard)
  @Post("eligibility")
  async eligibility(@Req() req: AuthedReq, @Body() body: unknown) {
    const customerId = mustUserId(req);
    const parsed = EligibilityBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());

    return this.bnpl.eligibility(customerId, parsed.data);
  }

  /**
   * Originate BNPL loan (idempotent).
   * Snapshots plan at origination. :contentReference[oaicite:22]{index=22}
   */
  @UseGuards(SessionGuard)
  @Post("originate")
  async originate(@Req() req: AuthedReq, @Body() body: unknown) {
    const customerId = mustUserId(req);
    const parsed = OriginateBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());

    const audit = auditFromReq(req, "customer");
    return this.bnpl.originateLoan(customerId, parsed.data, audit);
  }

  /**
   * Customer payment intake (idempotent providerEventId; emits ledger-credit request event).
   * :contentReference[oaicite:23]{index=23}
   */
  @UseGuards(SessionGuard)
  @Post("pay")
  async pay(@Req() req: AuthedReq, @Body() body: unknown) {
    const customerId = mustUserId(req);
    const parsed = PayBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());

    const audit = auditFromReq(req, "customer");
    return this.bnpl.pay(customerId, parsed.data, audit);
  }
}
