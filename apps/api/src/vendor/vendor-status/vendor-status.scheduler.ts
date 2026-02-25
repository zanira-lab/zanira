import { Injectable } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import type { Queue } from "bullmq";
import { VENDOR_STATUS_QUEUE, VENDOR_STATUS_JOB_EVAL_SIGNALS } from "./vendor-status.jobs";

@Injectable()
export class VendorStatusScheduler {
  constructor(@InjectQueue(VENDOR_STATUS_QUEUE) private readonly q: Queue) {}

  // Call this from a cron, or from your app boot if you have a scheduler system.
  async enqueueEvalSignals() {
    await this.q.add(VENDOR_STATUS_JOB_EVAL_SIGNALS, {}, { removeOnComplete: 1000, removeOnFail: 1000 });
  }
}