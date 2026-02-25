// apps/api/src/vendor-kyc/vendor-kyc.jobs.ts
import { Injectable, Logger } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import type { Queue } from "bullmq";

export const VENDOR_KYC_QUEUE = "vendor_kyc";
export const VENDOR_KYC_JOB_VALIDATE = "vendor_kyc.validate_document";

@Injectable()
export class VendorKycJobs {
  private readonly log = new Logger("VendorKycJobs");

  constructor(@InjectQueue(VENDOR_KYC_QUEUE) private readonly q: Queue) {}

  async enqueueValidateDocument(payload: {
    docId: string;
  }) {
    await this.q.add(VENDOR_KYC_JOB_VALIDATE, payload, {
      attempts: 8,
      backoff: { type: "exponential", delay: 2_000 },
      removeOnComplete: 1000,
      removeOnFail: 2000,
    });

    this.log.debug(`enqueued ${VENDOR_KYC_JOB_VALIDATE} docId=${payload.docId}`);
  }
}