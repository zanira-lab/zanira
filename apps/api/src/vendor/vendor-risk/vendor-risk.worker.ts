import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import { VendorRiskRepo } from "./vendor-risk.repo";
import { VendorRiskService } from "./vendor-risk.service";
import { VENDOR_RISK_QUEUE, VENDOR_RISK_JOB_RECOMPUTE } from "./vendor-risk.jobs";

@Processor(VENDOR_RISK_QUEUE)
@Injectable()
export class VendorRiskWorker extends WorkerHost {
  private readonly log = new Logger("VendorRiskWorker");

  constructor(
    private readonly repo: VendorRiskRepo,
    private readonly svc: VendorRiskService,
  ) {
    super();
  }

  async process(job: Job): Promise<any> {
    if (job.name !== VENDOR_RISK_JOB_RECOMPUTE) return;

    const batch = await this.repo.listVendorsNeedingScore(200);
    let computed = 0;
    let enforced = 0;

    for (const v of batch) {
      const vendorId = String(v.vendor_id);
      try {
        await this.svc.computeForVendor(vendorId);
        computed++;

        const r = await this.svc.enforceFromScore(vendorId);
        if (r?.action && r.action !== "none") enforced++;
      } catch (e) {
        this.log.warn(`risk compute/enforce failed vendor=${vendorId}: ${e instanceof Error ? e.message : String(e)}`);
        // fail-closed: do not auto-handle signals here; leave for admin review
      }
    }

    return { ok: true, computed, enforced };
  }
}