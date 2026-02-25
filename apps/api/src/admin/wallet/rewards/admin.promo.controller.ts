import { Body, Controller, Get, HttpCode, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { SessionGuard } from "../../../security/guards/session.guard";
import { WalletPromoRepo } from "../../../wallet/promo/promo.repo";

const CreateBody = z.object({
  code: z.string().min(3).max(32),
  amountMinor: z.string().regex(/^\d+$/).max(30),
  startsAt: z.string().max(64).optional(),
  expiresAt: z.string().max(64).optional(),
  maxTotalUses: z.number().int().min(1).max(10_000_000).optional(),
  maxUsesPerUser: z.number().int().min(1).max(10_000).optional(),
  minOrderTotalMinor: z.string().regex(/^\d+$/).max(30).optional(),
  requiresFirstOrder: z.boolean().optional(),
  eligibleUserIds: z.array(z.string().min(1).max(140)).max(50_000).optional(),
  conditionsJson: z.any().optional(),
  adminId: z.string().min(1).max(140),
});

const VoidBody = z.object({
  code: z.string().min(3).max(32),
  reason: z.string().min(1).max(200),
  adminId: z.string().min(1).max(140),
});

@Controller("/admin/wallet/promo")
export class AdminWalletPromoController {
  constructor(private readonly repo: WalletPromoRepo) {}

  @UseGuards(SessionGuard)
  @Get("/list")
  async list(@Query("limit") limit="50", @Query("offset") offset="0", @Query("status") status?: string) {
    const lim = Math.max(1, Math.min(Number(limit) || 50, 200));
    const off = Math.max(0, Number(offset) || 0);
    const st = status && ["ACTIVE","VOIDED","EXPIRED"].includes(status) ? (status as any) : null;
    return this.repo.adminListPromos(lim, off, st);
  }

  @UseGuards(SessionGuard)
  @Post("/create")
  @HttpCode(200)
  async create(@Body() body: any) {
    const b = CreateBody.parse(body);
    const id = await this.repo.adminCreateOrUpdatePromo({
      code: b.code,
      amountMinor: b.amountMinor,
      startsAt: b.startsAt ?? null,
      expiresAt: b.expiresAt ?? null,
      maxTotalUses: b.maxTotalUses ?? null,
      maxUsesPerUser: b.maxUsesPerUser ?? null,
      minOrderTotalMinor: b.minOrderTotalMinor ?? null,
      requiresFirstOrder: b.requiresFirstOrder ?? false,
      eligibleUserIds: b.eligibleUserIds ?? null,
      conditionsJson: b.conditionsJson ?? {},
      adminId: b.adminId,
    });
    return { ok: true, id };
  }

  @UseGuards(SessionGuard)
  @Patch("/void")
  @HttpCode(200)
  async voidCode(@Body() body: any) {
    const b = VoidBody.parse(body);
    const n = await this.repo.adminVoidPromo(b.code, b.adminId, b.reason);
    return { ok: true, voided: n };
  }
}
