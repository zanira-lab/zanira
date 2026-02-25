import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";

import { VENDOR_PAYOUT_QUEUE, JOB_RELEASE_TICK } from "./vendor-payout.jobs";
import { VendorPayoutService } from "./vendor-payout.service";

@Processor(VENDOR_PAYOUT_QUEUE)
@Injectable()
export class VendorPayoutReleaseWorker extends WorkerHost {
  private readonly log = new Logger("VendorPayoutReleaseWorker");

  constructor(private readonly svc: VendorPayoutService) {
    super();
  }

  async process(job: Job): Promise<any> {
    if (job.name !== JOB_RELEASE_TICK) return;

    const r = await this.svc.releaseMatured(500);
    this.log.log(`release processed=${r.processed}`);
    return r;
  }
}