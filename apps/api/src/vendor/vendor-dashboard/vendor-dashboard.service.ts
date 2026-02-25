import { Injectable, NotFoundException } from "@nestjs/common";
import { VendorDashboardRepo } from "./vendor-dashboard.repo";
import { AuditService } from "../../audit/audit.service";
import { AUDIT_ACTIONS } from "../../audit/audit.taxonomy";
import { VendorOrdersAdapter } from "./adapters/vendor-orders.adapter";
import { VendorLedgerAdapter } from "./adapters/vendor-ledger.adapter";

function pct(n: number, d: number) {
  if (d <= 0) return 0;
  const p = Math.floor((n / d) * 100);
  return Math.max(0, Math.min(100, p));
}

@Injectable()
export class VendorDashboardService {
  constructor(
    private readonly repo: VendorDashboardRepo,
    private readonly orders: VendorOrdersAdapter,
    private readonly ledger: VendorLedgerAdapter,
    private readonly audit: AuditService,
  ) {}

  async refreshVendor(vendorId: string, opts: { days: number }) {
    // 1) Orders agg (from adapter)
    const o30 = await this.orders.agg30d(vendorId);

    // 2) Settlement (from adapter)
    const st = await this.ledger.settlement30d(vendorId);

    // 3) Derived analytics
    const deliveryRate = pct(o30.delivered30d, o30.ordersTotal30d);
    const cancellationRate = pct(o30.cancelled30d, o30.ordersTotal30d);
    const returnRate = pct(o30.returned30d, o30.delivered30d);

    // avg_fulfillment_hours_30d is adapter-specific; default 0
    const avgFulfillmentHours = 0;

    // 4) Snapshot upsert
    await this.repo.upsertSnapshot(vendorId, {
      orders_total_30d: o30.ordersTotal30d,
      orders_delivered_30d: o30.delivered30d,
      orders_cancelled_30d: o30.cancelled30d,
      orders_returned_30d: o30.returned30d,

      gross_revenue_30d: o30.grossRevenue30d.toString(),
      refunds_30d: o30.refunds30d.toString(),
      fees_30d: st.fees30d.toString(),
      net_revenue_30d: st.netRevenue30d.toString(),

      withdrawable_balance: st.withdrawable.toString(),
      held_balance: st.held.toString(),
      next_release_at: st.nextReleaseAt,

      delivery_rate_30d: deliveryRate,
      cancellation_rate_30d: cancellationRate,
      return_rate_30d: returnRate,
      avg_fulfillment_hours_30d: avgFulfillmentHours,

      breakdown: JSON.stringify({
        version: 1,
        notes: "Snapshot computed by dashboard worker",
      }),
    });

    // 5) Timeseries (daily)
    const daily = await this.orders.dailyAgg(vendorId, opts.days);
    const tsRows = daily.map((d) => ({
      day: d.day,
      ordersTotal: d.ordersTotal,
      ordersDelivered: d.ordersDelivered,
      grossRevenue: d.grossRevenue,
      // net/fees: if you can compute from ledger per day later; for now:
      netRevenue: d.grossRevenue - d.refunds,
      refunds: d.refunds,
      fees: 0n,
    }));
    await this.repo.upsertTimeseries(vendorId, tsRows);

    // 6) Alerts feed rules (fail-closed: only create alerts, never delete)
    if (st.withdrawable > 0n && st.held > st.withdrawable) {
      await this.repo.createAlert({
        vendorId,
        severity: "info",
        type: "settlement",
        title: "Funds on hold",
        message: "Some funds are currently held and will be released later.",
        meta: { held: st.held.toString(), withdrawable: st.withdrawable.toString() },
      });
    }

    if (cancellationRate >= 30) {
      await this.repo.createAlert({
        vendorId,
        severity: "warn",
        type: "performance",
        title: "High cancellation rate",
        message: `Your cancellation rate is ${cancellationRate}% over the last 30 days.`,
        meta: { cancellationRate },
      });
    }

    // audit (optional) — uses existing taxonomy style; adjust if you add vendor.risk.* etc later
    await this.audit.write({
      action: AUDIT_ACTIONS.system.health, // safe existing action; OR create vendor.dashboard.refreshed if you add it to taxonomy
      actorType: "system",
      actorId: "vendor-dashboard-worker",
      targetType: "vendor",
      targetId: vendorId,
      meta: { kind: "vendor_dashboard_refresh" },
    } as any);

    return { vendorId, ok: true };
  }

  async getSummaryByOwner(ownerUserId: string) {
    const vendorId = await this.repo.getVendorIdByOwner(ownerUserId);
    if (!vendorId) throw new NotFoundException("VENDOR_NOT_FOUND");
    const snap = await this.repo.readSnapshot(vendorId);
    if (!snap) return { vendorId, snapshot: null };
    return { vendorId, snapshot: snap };
  }

  async getTimeseriesByOwner(ownerUserId: string, days: number) {
    const vendorId = await this.repo.getVendorIdByOwner(ownerUserId);
    if (!vendorId) throw new NotFoundException("VENDOR_NOT_FOUND");
    return { vendorId, rows: await this.repo.readTimeseries(vendorId, days) };
  }

  async getOrdersAggByOwner(ownerUserId: string) {
    const vendorId = await this.repo.getVendorIdByOwner(ownerUserId);
    if (!vendorId) throw new NotFoundException("VENDOR_NOT_FOUND");
    const snap = await this.repo.readSnapshot(vendorId);
    return {
      vendorId,
      orders: snap
        ? {
            total30d: snap.orders_total_30d,
            delivered30d: snap.orders_delivered_30d,
            cancelled30d: snap.orders_cancelled_30d,
            returned30d: snap.orders_returned_30d,
          }
        : null,
    };
  }

  async getSettlementByOwner(ownerUserId: string) {
    const vendorId = await this.repo.getVendorIdByOwner(ownerUserId);
    if (!vendorId) throw new NotFoundException("VENDOR_NOT_FOUND");
    const snap = await this.repo.readSnapshot(vendorId);
    return {
      vendorId,
      settlement: snap
        ? {
            withdrawable: snap.withdrawable_balance,
            held: snap.held_balance,
            nextReleaseAt: snap.next_release_at,
          }
        : null,
    };
  }

  async listAlertsByOwner(ownerUserId: string, q: { status?: string; limit: number; offset: number }) {
    const vendorId = await this.repo.getVendorIdByOwner(ownerUserId);
    if (!vendorId) throw new NotFoundException("VENDOR_NOT_FOUND");
    return { vendorId, alerts: await this.repo.listAlerts(vendorId, { status: q.status ?? null, limit: q.limit, offset: q.offset }) };
  }

  async markAlertReadByOwner(ownerUserId: string, alertId: string) {
    const vendorId = await this.repo.getVendorIdByOwner(ownerUserId);
    if (!vendorId) throw new NotFoundException("VENDOR_NOT_FOUND");
    const row = await this.repo.markAlertRead(vendorId, alertId);
    if (!row) throw new NotFoundException("ALERT_NOT_FOUND");
    return row;
  }
}