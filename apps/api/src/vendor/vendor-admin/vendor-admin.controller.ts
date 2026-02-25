import { Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { SessionGuard } from "../../security/guards/session.guard";
import { AdminOnlyGuard } from "../../admin/guards/admin-only.guard";
import { VendorStatusRepo } from "../vendor-status/vendor-status.repo";

@Controller("admin/vendors")
@UseGuards(SessionGuard, AdminOnlyGuard)
export class AdminVendorsController {
  constructor(private readonly repo: VendorStatusRepo) {}

  @Get(":vendorId/signals")
  async signals(@Param("vendorId") vendorId: string) {
    // quick: reuse repo listOpenSignals but you can add vendor scoped list
    const all = await this.repo.listOpenSignals(500);
    return all.filter((s: any) => String(s.vendor_id) === vendorId);
  }

  @Post("signals/:signalId/handled")
  handled(@Param("signalId") signalId: string) {
    return this.repo.markSignalHandled(signalId);
  }

  @Get(":vendorId/status-history")
  async history(@Param("vendorId") vendorId: string, @Query() q: any) {
    const limit = Math.max(1, Math.min(200, Number(q.limit ?? 100)));
    // direct query is fine here; keep it in repo if you prefer
    const r = await (this.repo as any).db.query(
      `
      SELECT *
      FROM app.vendor_status_events
      WHERE vendor_id=$1
      ORDER BY created_at DESC
      LIMIT $2
      `,
      [vendorId, limit],
    );
    return r.rows;
  }
}