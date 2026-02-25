import { Controller, Get, Param, Post, Query, Req, Sse, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { interval, map, switchMap, catchError, of } from "rxjs";

import { SessionGuard } from "../../security/guards/session.guard";
import { VendorOnlyGuard } from "../../vendor/guards/vendor-only.guard";
import { VendorDashboardService } from "./vendor-dashboard.service";
import { TimeseriesQuerySchema, AlertsQuerySchema } from "./vendor-dashboard.schemas";

type AuthedReq = Request & { auth?: { userId: string } };

@Controller("vendor/dashboard")
@UseGuards(SessionGuard, VendorOnlyGuard)
export class VendorDashboardController {
  constructor(private readonly svc: VendorDashboardService) {}

  @Get("summary")
  summary(@Req() req: AuthedReq) {
    return this.svc.getSummaryByOwner(String(req.auth!.userId));
  }

  @Get("timeseries")
  timeseries(@Req() req: AuthedReq, @Query() q: any) {
    const parsed = TimeseriesQuerySchema.parse(q);
    return this.svc.getTimeseriesByOwner(String(req.auth!.userId), parsed.days);
  }

  @Get("orders-agg")
  ordersAgg(@Req() req: AuthedReq) {
    return this.svc.getOrdersAggByOwner(String(req.auth!.userId));
  }

  @Get("settlement")
  settlement(@Req() req: AuthedReq) {
    return this.svc.getSettlementByOwner(String(req.auth!.userId));
  }

  @Get("alerts")
  alerts(@Req() req: AuthedReq, @Query() q: any) {
    const parsed = AlertsQuerySchema.parse(q);
    return this.svc.listAlertsByOwner(String(req.auth!.userId), parsed);
  }

  @Post("alerts/:id/read")
  read(@Req() req: AuthedReq, @Param("id") id: string) {
    return this.svc.markAlertReadByOwner(String(req.auth!.userId), id);
  }

  /**
   * Real-time metrics:
   * - SSE stream that emits summary every N seconds
   * - No sockets, no stateful server memory
   * - Safe for production behind load balancers
   */
  @Sse("stream")
  stream(@Req() req: AuthedReq) {
    const ownerUserId = String(req.auth!.userId);

    return interval(5000).pipe(
      switchMap(() =>
        this.svc.getSummaryByOwner(ownerUserId).then((v) => v).catch((e) => ({ error: e?.message ?? "ERR" })),
      ),
      map((data) => ({ data })),
      catchError(() => of({ data: { error: "STREAM_ERROR" } })),
    );
  }
}