import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Inject } from "@nestjs/common";
import type { Pool } from "pg";
import { DB_WALLET } from "../../db/db.tokens";
import { WalletPromoRepo } from "./promo.repo";
import { WalletPromoOrdersAdapter } from "./promo.adapter";
import type { PromoRedeemInput, PromoRedeemResult } from "./promo.types";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function isIsoDate(s: string) {
  const d = new Date(s);
  return Number.isFinite(d.getTime());
}

@Injectable()
export class WalletPromoService {
  constructor(
    private readonly repo: WalletPromoRepo,
    private readonly orders: WalletPromoOrdersAdapter,
    @Inject(DB_WALLET) private readonly db: Pool
  ) {}

  async redeem(input: PromoRedeemInput): Promise<PromoRedeemResult> {
    const idem = safeStr(input.idem, 80);
    const customerId = safeStr(input.customerId, 140);
    const code = safeStr(input.code, 32).toUpperCase();
    if (idem.length < 16) throw new BadRequestException("invalid idem");
    if (!customerId) throw new BadRequestException("invalid customerId");
    if (!code) throw new BadRequestException("invalid code");

    const promo = await this.repo.getPromoByCode(code);
    if (!promo) throw new NotFoundException("promo not found");
    if (promo.status === "VOIDED") throw new ForbiddenException("promo voided");

    const now = Date.now();
    if (promo.startsAt && isIsoDate(promo.startsAt) && new Date(promo.startsAt).getTime() > now) {
      throw new ForbiddenException("promo not started");
    }
    if (promo.expiresAt && isIsoDate(promo.expiresAt) && new Date(promo.expiresAt).getTime() <= now) {
      throw new ForbiddenException("promo expired");
    }

    if (Array.isArray(promo.eligibleUserIds) && promo.eligibleUserIds.length > 0) {
      if (!promo.eligibleUserIds.includes(customerId)) throw new ForbiddenException("not eligible");
    }

    const orderTotalMinor = BigInt(String(input.orderTotalMinor ?? "0"));
    if (promo.minOrderTotalMinor && BigInt(promo.minOrderTotalMinor) > orderTotalMinor) {
      throw new ForbiddenException("min order not met");
    }

    if (promo.requiresFirstOrder) {
      const isFirst = input.isFirstOrder ?? (await this.orders.isFirstOrder(customerId));
      if (!isFirst) throw new ForbiddenException("first order required");
    }

    const q = await this.db.query(
      `select app.post_wallet_promo_redeem(
         $1::text,$2::text,$3::text,
         $4::text,$5::bigint,$6::boolean
       ) as txn_id`,
      [
        idem,
        customerId,
        code,
        safeStr(input.orderId ?? "", 140),
        orderTotalMinor.toString(),
        !!(input.isFirstOrder ?? false),
      ]
    );

    return { txnId: q.rows[0].txn_id, promoCodeId: promo.id };
  }
}
