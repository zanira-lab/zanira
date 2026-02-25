// apps/api/src/vendor-kyc/vendor-kyc.validation.worker.ts
import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Job } from "bullmq";
import crypto from "crypto";

import { VendorKycRepo } from "./vendor-kyc.repo";
import { VendorKycStorage } from "./vendor-kyc.storage";
import { VENDOR_KYC_QUEUE, VENDOR_KYC_JOB_VALIDATE } from "./vendor-kyc.jobs";

function envNum(v: string | undefined, def: number) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}

function envStr(v: string | undefined, def: string) {
  const s = (v ?? "").trim();
  return s ? s : def;
}

@Processor(VENDOR_KYC_QUEUE)
@Injectable()
export class VendorKycValidationWorker extends WorkerHost {
  private readonly log = new Logger("VendorKycValidationWorker");

  private readonly maxBytes: number;
  private readonly allowedContentTypes = new Set(["image/jpeg", "image/png", "application/pdf"]);

  private readonly scanMode: "off" | "clamd";
  private readonly scanTimeoutMs: number;

  constructor(
    private readonly repo: VendorKycRepo,
    private readonly storage: VendorKycStorage,
    private readonly config: ConfigService,
  ) {
    super();

    this.maxBytes = envNum(this.config.get<string>("KYC_MAX_BYTES"), 5 * 1024 * 1024);

    // NOTE: clamd support is intentionally fail-closed until you implement it.
    this.scanMode =
      envStr(this.config.get<string>("KYC_AV_MODE"), "off").toLowerCase() === "clamd" ? "clamd" : "off";

    this.scanTimeoutMs = envNum(this.config.get<string>("KYC_SCAN_TIMEOUT_MS"), 8000);
  }

  async process(job: Job): Promise<any> {
    if (job.name !== VENDOR_KYC_JOB_VALIDATE) return;

    const docId = String((job.data as any)?.docId ?? "").trim();
    if (!docId) throw new Error("docId required");

    const doc = await this.repo.getDocument(docId);
    if (!doc) throw new Error("DOC_NOT_FOUND");

    // Fail-closed: if doc already terminal, do not keep flipping it.
    if (doc.status === "clean" || doc.status === "infected" || doc.status === "rejected") {
      return { ok: true, skipped: true, status: doc.status };
    }

    await this.repo.setDocumentStatus({ docId, status: "scanning", avEngine: "worker", avResult: "scanning" });

    // 1) HEAD object from storage (never trust DB mime/size)
    const storageKey = String((doc as any).storage_key ?? "").trim();
    if (!storageKey) {
      await this.repo.setDocumentStatus({
        docId,
        status: "rejected",
        avEngine: "policy",
        avResult: "missing_storage_key",
      });
      return { ok: false, reason: "MISSING_STORAGE_KEY" };
    }

    const head = await this.storage.head(storageKey);

    if (head.size <= 0 || head.size > this.maxBytes) {
      await this.repo.setDocumentStatus({
        docId,
        status: "rejected",
        avEngine: "policy",
        avResult: `size=${head.size}`,
      });
      return { ok: false, reason: "SIZE_POLICY" };
    }

    if (!this.allowedContentTypes.has(head.mime)) {
      await this.repo.setDocumentStatus({
        docId,
        status: "rejected",
        avEngine: "policy",
        avResult: `mime=${head.mime}`,
      });
      return { ok: false, reason: "TYPE_POLICY" };
    }

    // 2) Integrity: compute sha256 by streaming from object storage.
    //    (bounded by size policy above)
    let computedSha = "";
    try {
      // Reuse openReadStream (keeps backwards-compat and avoids adding more methods)
      const { stream } = await this.storage.openReadStream(storageKey);
      const hash = crypto.createHash("sha256");

      await new Promise<void>((resolve, reject) => {
        stream.on("data", (chunk: Buffer) => hash.update(chunk));
        stream.on("error", reject);
        stream.on("end", () => {
          computedSha = hash.digest("hex");
          resolve();
        });
      });
    } catch (e) {
      await this.repo.setDocumentStatus({
        docId,
        status: "rejected",
        avEngine: "read",
        avResult: e instanceof Error ? e.message : String(e),
      });
      return { ok: false, reason: "READ_FAILED" };
    }

    const expectedSha = doc.sha256 ? String(doc.sha256) : null;
    if (expectedSha && computedSha && expectedSha.toLowerCase() !== computedSha.toLowerCase()) {
      await this.repo.setDocumentStatus({
        docId,
        status: "rejected",
        avEngine: "integrity",
        avResult: "sha256_mismatch",
      });
      return { ok: false, reason: "SHA_MISMATCH" };
    }

    // 3) Virus scanning hook (fail-closed if enabled until implemented)
    if (this.scanMode === "clamd") {
      // You can implement clamd streaming scan here with a timeout.
      // Since this is "high security", we FAIL CLOSED for now.
      await this.repo.setDocumentStatus({
        docId,
        status: "rejected",
        avEngine: "clamd",
        avResult: `clamd_enabled_fail_closed_timeout=${this.scanTimeoutMs}`,
      });
      return { ok: false, reason: "AV_NOT_IMPLEMENTED" };
    }

    // Mark doc clean
    await this.repo.setDocumentStatus({
      docId,
      status: "clean",
      avEngine: "off",
      avResult: "clean",
    });

    // 4) Auto-transition request: draft -> submitted (idempotent)
    await this.repo.transitionRequestToSubmitted(doc.kyc_request_id);

    return { ok: true };
  }
}