import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";

import { VENDOR_PAYOUT_QUEUE, JOB_SCHEDULER_TICK } from "./vendor-payout.jobs";
import { VendorPayoutService } from "./vendor-payout.service";

@Processor(VENDOR_PAYOUT_QUEUE)
@Injectable()
export class VendorPayoutSchedulerWorker extends WorkerHost {
  private readonly log = new Logger("VendorPayoutSchedulerWorker");

  constructor(private readonly svc: VendorPayoutService) {
    super();
  }

  async process(job: Job): Promise<any> {
    if (job.name !== JOB_SCHEDULER_TICK) return;

    const r = await this.svc.runScheduledPayoutIfDue();
    if (r.skipped) this.log.log(`scheduler skipped: ${r.reason}`);
    else this.log.log(`scheduler run window=${(r as any).windowKey ?? "-"} queued=${(r as any).queued ?? 0} runId=${(r as any).runId ?? "-"}`);
    return r;
  }
}