// apps/api/src/bnpl/adapters/commerce.orders.adapter.ts
import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { Inject } from "@nestjs/common";
import type { Pool } from "pg";
import { DB_COMMERCE } from "../../db/db.tokens";

/**
 * High-security, read-only Commerce adapter for BNPL.
 *
 * Goal:
 * ✅ Prevent BNPL originate fraud by verifying:
 * - orderId exists
 * - order belongs to customerId
 * - currency matches
 * - principalCents matches expected payable amount (or within a strict tolerance)
 * - vendorId matches (when provided)
 *
 * IMPORTANT:
 * - This adapter assumes your commerce DB has an "orders" table with:
 *   id, customer_id, vendor_id, currency, total_cents, status, created_at
 *
 * If your actual table/columns differ, change ONLY the SQL select/where mappings.
 */

export type CommerceOrderCheck = {
  orderId: string;
  customerId: string;
  vendorId: string | null;
  currency: string;
  totalCents: number;
  status: string;
  createdAt: string;
};

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function upper3(v: unknown) {
  const s = String(v ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) throw new BadRequestException("currency must be 3 letters");
  return s;
}

function clampInt(n: unknown, min: number, max: number) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

@Injectable()
export class CommerceOrdersAdapter {
  constructor(@Inject(DB_COMMERCE) private readonly db: Pool) {}

  /**
   * Verify order ownership + amounts for BNPL originate.
   * Throws Forbidden/BadRequest if anything looks wrong.
   *
   * @param strictMatch if true, principal must equal order total exactly
   * @param toleranceCents optional tolerance (e.g. taxes/rounding). Default 0.
   */
  async assertOrderEligibleForBnpl(args: {
    orderId: string;
    customerId: string;
    vendorId: string | null;
    currency: string;
    principalCents: number;
    strictMatch?: boolean;
    toleranceCents?: number;
    allowedStatuses?: string[]; // optional: e.g. ["pending_payment","created","awaiting_payment"]
  }): Promise<CommerceOrderCheck> {
    const orderId = safeStr(args.orderId, 120);
    const customerId = safeStr(args.customerId, 80);
    const vendorId = args.vendorId ? safeStr(args.vendorId, 80) : null;
    const currency = upper3(args.currency);
    const principalCents = clampInt(args.principalCents, 1, 2_000_000_000);

    if (!orderId) throw new BadRequestException("orderId required");
    if (!customerId) throw new BadRequestException("customerId required");

    const strictMatch = args.strictMatch ?? true;
    const tolerance = clampInt(args.toleranceCents ?? 0, 0, 50_000); // cap tolerance to avoid abuse
    const allowedStatuses = (args.allowedStatuses ?? []).map((s) => safeStr(s, 40)).filter(Boolean);

    // --- Adjust this SQL to match your commerce schema exactly ---
    // ✅ Use customer_id in WHERE for ownership enforcement (defense-in-depth).
    const q = `
      select
        id::text as "orderId",
        customer_id::text as "customerId",
        vendor_id::text as "vendorId",
        currency::text as "currency",
        total_cents::bigint as "totalCents",
        status::text as "status",
        created_at::timestamptz as "createdAt"
      from commerce.orders
      where id = $1
        and customer_id = $2
      limit 1
    `;

    const r = await this.db.query<CommerceOrderCheck>(q, [orderId, customerId]);
    const row = r.rows[0];
    if (!row) {
      // Could be: not found OR not owned — do not leak which one.
      throw new ForbiddenException("Order not found");
    }

    const orderCurrency = upper3(row.currency);
    if (orderCurrency !== currency) throw new BadRequestException("Order currency mismatch");

    const orderTotal = clampInt(row.totalCents, 1, 2_000_000_000);

    if (strictMatch) {
      if (principalCents !== orderTotal) throw new BadRequestException("Amount must match order total");
    } else {
      // tolerance mode (use carefully)
      if (Math.abs(principalCents - orderTotal) > tolerance) {
        throw new BadRequestException("Amount outside allowed tolerance");
      }
    }

    if (vendorId) {
      const ov = row.vendorId ? safeStr(row.vendorId, 80) : null;
      if (!ov || ov !== vendorId) throw new BadRequestException("Order vendor mismatch");
    }

    if (allowedStatuses.length) {
      const st = safeStr(row.status, 40);
      if (!allowedStatuses.includes(st)) {
        throw new ForbiddenException("Order not in a payable state");
      }
    }

    return {
      orderId: row.orderId,
      customerId: row.customerId,
      vendorId: row.vendorId ?? null,
      currency: orderCurrency,
      totalCents: orderTotal,
      status: safeStr(row.status, 40),
      createdAt: String(row.createdAt),
    };
  }
}
