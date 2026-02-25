import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import { VENDOR_DASHBOARD_QUEUE, VENDOR_DASHBOARD_JOB_REFRESH } from "./vendor-dashboard.jobs";
import { VendorDashboardService } from "./vendor-dashboard.service";

@Processor(VENDOR_DASHBOARD_QUEUE)
@Injectable()
export class VendorDashboardWorker extends WorkerHost {
  private readonly log = new Logger("VendorDashboardWorker");

  constructor(private readonly svc: VendorDashboardService) {
    super();
  }

  async process(job: Job) {
    if (job.name !== VENDOR_DASHBOARD_JOB_REFRESH) return;

    const vendorId = String((job.data as any)?.vendorId ?? "");
    if (!vendorId) throw new Error("vendorId required");

    try {
      const r = await this.svc.refreshVendor(vendorId, { days: 30 });
     return { ...r, ok: true };
    } catch (e) {
      this.log.warn(`refresh failed vendor=${vendorId}: ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    }
  }
}