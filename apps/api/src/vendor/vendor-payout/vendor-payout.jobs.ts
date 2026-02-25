import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import type { Queue } from "bullmq";

export const VENDOR_PAYOUT_QUEUE = "vendor_payout";
export const JOB_RELEASE_TICK = "release_tick";
export const JOB_SCHEDULER_TICK = "scheduler_tick";
export const JOB_OUTBOX_TICK = "outbox_tick";

@Injectable()
export class VendorPayoutJobs implements OnModuleInit {
  private readonly log = new Logger("VendorPayoutJobs");

  constructor(@InjectQueue(VENDOR_PAYOUT_QUEUE) private readonly q: Queue) {}

  async onModuleInit() {
    // Repeatable ticks (production-safe)
    // - release: every 5 minutes
    // - scheduler: every 10 minutes
    // - outbox: every 15 seconds (fast retries)
    await this.q.add(JOB_RELEASE_TICK, { }, { repeat: { every: 5 * 60 * 1000 }, removeOnComplete: 1000, removeOnFail: 2000 });
    await this.q.add(JOB_SCHEDULER_TICK, { }, { repeat: { every: 10 * 60 * 1000 }, removeOnComplete: 1000, removeOnFail: 2000 });
    await this.q.add(JOB_OUTBOX_TICK, { }, { repeat: { every: 15 * 1000 }, removeOnComplete: 1000, removeOnFail: 2000 });

    this.log.log("Repeatable vendor payout jobs scheduled");
  }

  // Admin "run now" hook
  runSchedulerNow(reason = "manual") {
    return this.q.add(JOB_SCHEDULER_TICK, { reason }, { removeOnComplete: 1000, removeOnFail: 2000 });
  }

  // Admin "outbox now" hook
  runOutboxNow(reason = "manual") {
    return this.q.add(JOB_OUTBOX_TICK, { reason }, { removeOnComplete: 1000, removeOnFail: 2000 });
  }

  runReleaseNow(reason = "manual") {
    return this.q.add(JOB_RELEASE_TICK, { reason }, { removeOnComplete: 1000, removeOnFail: 2000 });
  }
}