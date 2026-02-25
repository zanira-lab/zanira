// apps/api/src/bnpl/jobs/bnpl-vendor-benefits.job.ts
import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import os from "os";

import { BnplRepo } from "../bnpl.repo";

function dayKey(d: Date) {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${da}`;
}

/**
 * BNPL Vendor Benefits Aggregation Job
 * - Aggregates allocation rows into daily vendor benefit summaries
 * - Writes:
 *   1) vendor_daily
 *   2) vendor_customer_daily
 *   3) vendor_product_daily  ✅
 *
 * Assumption for product aggregation:
 * - allocation rows already carry product_id (preferred), OR your query for listAllocationsSince joins it in.
 * - If product_id is not present, product aggregation is skipped safely.
 *
 * External key design (recommended for allocation idempotency elsewhere):
 *   alloc:<paymentId>:<installmentId or 'none'>:<kind>:<seq>
 */
@Injectable()
export class BnplVendorBenefitsJob {
  private readonly log = new Logger("BnplVendorBenefitsJob");
  private readonly lockedBy = `job:bnpl_vendor_benefits:${os.hostname()}:${process.pid}`;

  constructor(private readonly repo: BnplRepo) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async tick() {
    // ✅ repo signature: tryAcquireJobLock(name, lockedBy, ttlMs)
    const got = await this.repo.tryAcquireJobLock("bnpl_vendor_benefits", this.lockedBy, 120_000);
    if (!got) return;

    try {
      const state = await this.repo.getJobState("bnpl_vendor_benefits");
      let cursor = state.lastAllocationCreatedAt;

      // Process in chunks to avoid long locks
      for (let loop = 0; loop < 20; loop++) {
        const rows = await this.repo.listAllocationsSince(cursor, 2000);
        if (!rows.length) break;

        // Aggregate in memory (fast)
        const daily = new Map<string, any>();
        const byCustomer = new Map<string, any>();
        const byProduct = new Map<string, any>();

        for (const a of rows) {
          const createdAt = new Date(String((a as any).created_at));
          const day = dayKey(createdAt);

          const vendorId = String((a as any).vendor_id ?? "");
          const customerId = String((a as any).customer_id ?? "");
          const orderId = String((a as any).order_id ?? "");
          if (!vendorId || !customerId) continue;

          const amount = Number((a as any).amount_cents ?? 0);
          const principal = Number((a as any).principal_cents ?? 0);
          const vend = Number((a as any).vendor_earned_cents ?? 0);
          const plat = Number((a as any).platform_fee_cents ?? 0);
          const heldVend = (a as any).is_held ? vend : 0;

          // -----------------------------
          // Vendor Daily
          // -----------------------------
          const dKey = `${vendorId}|${day}`;
          const d = daily.get(dKey) ?? {
            vendorId,
            day,
            amountCents: 0,
            principalCents: 0,
            vendorEarnedCents: 0,
            platformFeeCents: 0,
            allocationsCount: 0,
            customers: new Set<string>(),
            orders: new Set<string>(),
            heldVendorEarnedCents: 0,
          };

          d.amountCents += amount;
          d.principalCents += principal;
          d.vendorEarnedCents += vend;
          d.platformFeeCents += plat;
          d.allocationsCount += 1;
          d.customers.add(customerId);
          if (orderId) d.orders.add(orderId);
          d.heldVendorEarnedCents += heldVend;
          daily.set(dKey, d);

          // -----------------------------
          // Vendor x Customer Daily
          // -----------------------------
          const cKey = `${vendorId}|${customerId}|${day}`;
          const c = byCustomer.get(cKey) ?? {
            vendorId,
            customerId,
            day,
            amountCents: 0,
            vendorEarnedCents: 0,
            allocationsCount: 0,
            orders: new Set<string>(),
            heldVendorEarnedCents: 0,
          };

          c.amountCents += amount;
          c.vendorEarnedCents += vend;
          c.allocationsCount += 1;
          if (orderId) c.orders.add(orderId);
          c.heldVendorEarnedCents += heldVend;
          byCustomer.set(cKey, c);

          // -----------------------------
          // Vendor x Product Daily ✅
          // -----------------------------
          const productId = String((a as any).product_id ?? "");
          if (productId) {
            const pKey = `${vendorId}|${productId}|${day}`;
            const p = byProduct.get(pKey) ?? {
              vendorId,
              productId,
              day,
              amountCents: 0,
              vendorEarnedCents: 0,
              allocationsCount: 0,
              customers: new Set<string>(),
              heldVendorEarnedCents: 0,
            };

            p.amountCents += amount;
            p.vendorEarnedCents += vend;
            p.allocationsCount += 1;
            p.customers.add(customerId);
            p.heldVendorEarnedCents += heldVend;
            byProduct.set(pKey, p);
          }
        }

        // Persist vendor daily aggregates
        for (const v of daily.values()) {
          await this.repo.upsertVendorBenefitDaily({
            vendorId: v.vendorId,
            day: v.day,
            amountCents: v.amountCents,
            principalCents: v.principalCents,
            vendorEarnedCents: v.vendorEarnedCents,
            platformFeeCents: v.platformFeeCents,
            allocationsCount: v.allocationsCount,
            distinctCustomers: v.customers.size,
            distinctOrders: v.orders.size,
            heldVendorEarnedCents: v.heldVendorEarnedCents,
          });
        }

        // Persist vendor x customer daily aggregates
        for (const v of byCustomer.values()) {
          await this.repo.upsertVendorBenefitCustomerDaily({
            vendorId: v.vendorId,
            customerId: v.customerId,
            day: v.day,
            amountCents: v.amountCents,
            vendorEarnedCents: v.vendorEarnedCents,
            allocationsCount: v.allocationsCount,
            distinctOrders: v.orders.size,
            heldVendorEarnedCents: v.heldVendorEarnedCents,
          });
        }

        // Persist vendor x product daily aggregates ✅
        for (const v of byProduct.values()) {
          await this.repo.upsertVendorBenefitProductDaily({
            vendorId: v.vendorId,
            productId: v.productId,
            day: v.day,
            amountCents: v.amountCents,
            vendorEarnedCents: v.vendorEarnedCents,
            allocationsCount: v.allocationsCount,
            distinctCustomers: v.customers.size,
            heldVendorEarnedCents: v.heldVendorEarnedCents,
          });
        }

        // Advance cursor to last row created_at
        cursor = String((rows as any[])[rows.length - 1]!.created_at);
        await this.repo.setJobState("bnpl_vendor_benefits", cursor);
      }
    } catch (e) {
      this.log.error(`job failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      // ✅ repo signature: releaseJobLock(name, lockedBy)
      await this.repo.releaseJobLock("bnpl_vendor_benefits", this.lockedBy);
    }
  }
}