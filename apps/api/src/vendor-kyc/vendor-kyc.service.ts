// apps/api/src/vendor-kyc/vendor-kyc.service.ts
import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { VendorKycRepo } from "./vendor-kyc.repo";
import { VendorKycStorage } from "./vendor-kyc.storage";
import { VendorKycJobs } from "./vendor-kyc.jobs";
import { AuditService } from "../audit/audit.service";
import { AUDIT_ACTIONS } from "../audit/audit.taxonomy";
import type { KycDocType, KycRequestStatus } from "./vendor-kyc.types";
import { VendorStatusService } from "../vendor/vendor-status/vendor-status.service";

type AuditCtx = {
  actorType: "vendor" | "admin" | "system";
  actorId: string;
  requestId?: string;
  ip?: string;
  ua?: string;
};

function safeStr(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

@Injectable()
export class VendorKycService {
  private readonly ttlSeconds: number;
  private readonly allowedContentTypes = new Set(["image/jpeg", "image/png", "application/pdf"]);

  constructor(
    private readonly repo: VendorKycRepo,
    private readonly storage: VendorKycStorage,
    private readonly jobs: VendorKycJobs,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
    private readonly vendorStatus: VendorStatusService,
  ) {
    this.ttlSeconds = Number(this.config.get<string>("KYC_PRESIGN_TTL_SECONDS") ?? "300") || 300;
  }

  private auditCtx(audit: AuditCtx) {
    return { ip: audit.ip, ua: audit.ua, requestId: audit.requestId };
  }

  // ------------------------------------------------------------
  // Vendor endpoints
  // ------------------------------------------------------------

  async vendorRequestUploadSlot(
    audit: AuditCtx,
    ownerUserId: string,
    input: { docType: KycDocType; contentType: string; fileName?: string | null },
  ) {
    const v = await this.repo.requireVendorIdByOwnerUserId(ownerUserId);
    if (!v) throw new NotFoundException("Vendor profile not found. Run vendor bootstrap.");
    if (String(v.vendorStatus).toLowerCase() === "rejected") throw new ForbiddenException("Vendor rejected");

    const req = await this.repo.getOrCreateOpenRequest(v.vendorId);

    // DB statuses only: draft/submitted/approved/rejected
    if (req.status === "approved") throw new ForbiddenException("KYC already approved");
    if (req.status === "rejected") throw new ForbiddenException("KYC rejected; contact support");

    const contentType = String(input.contentType ?? "").trim();
    if (!this.allowedContentTypes.has(contentType)) {
      throw new BadRequestException("KYC_CONTENT_TYPE_NOT_ALLOWED");
    }

    // Always server-generate storage key
    const storageKey = `kyc/${v.vendorId}/${crypto.randomUUID()}`;

    const { putUrl } = await this.storage.presignPut({
      storageKey,
      contentType,
    });

    // We do NOT write a document row here; we only do it on confirm.
    return {
      kycRequestId: req.id,
      storageKey,
      putUrl,
      expiresInSeconds: this.ttlSeconds,
    };
  }

  async vendorConfirmUpload(
    audit: AuditCtx,
    ownerUserId: string,
    input: { storageKey: string; docType: KycDocType; sha256?: string; fileName?: string | null },
  ) {
    const v = await this.repo.requireVendorIdByOwnerUserId(ownerUserId);
    if (!v) throw new NotFoundException("Vendor profile not found. Run vendor bootstrap.");
    if (String(v.vendorStatus).toLowerCase() === "rejected") throw new ForbiddenException("Vendor rejected");

    const req = await this.repo.getOrCreateOpenRequest(v.vendorId);

    const storageKey = String(input.storageKey ?? "").trim();
    if (!storageKey) throw new BadRequestException("KYC_STORAGE_KEY_REQUIRED");

    // Fail-closed: key must be scoped to this vendor
    if (!storageKey.startsWith(`kyc/${v.vendorId}/`)) {
      throw new BadRequestException("KYC_STORAGE_KEY_INVALID");
    }

    const head = await this.storage.head(storageKey);

    if (!this.allowedContentTypes.has(head.mime)) {
      throw new BadRequestException("KYC_CONTENT_TYPE_NOT_ALLOWED");
    }
    if (head.size <= 0) {
      throw new BadRequestException("KYC_EMPTY_UPLOAD");
    }

    const sha256 = safeStr(input.sha256, 64);
    const fileName = safeStr(input.fileName, 180);

    const doc = await this.repo.insertDocument({
      vendorId: v.vendorId,
      kycRequestId: req.id,
      docType: input.docType,
      storageKey,
      fileName,
      mimeType: head.mime,
      sizeBytes: head.size,
      sha256: sha256 ? sha256.toLowerCase() : null,
    });

    // Enqueue validation/scan
    await this.jobs.enqueueValidateDocument({ docId: doc.id });

    // Audit: submitted (request started)
    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.kyc.submitted,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor_kyc_request",
        targetId: req.id,
        meta: { vendorId: v.vendorId },
      },
      this.auditCtx(audit),
    );

    return { kycRequestId: req.id, documentId: doc.id, status: doc.status };
  }

  // ------------------------------------------------------------
  // Admin endpoints
  // ------------------------------------------------------------

  adminListRequests(q: { status?: KycRequestStatus; limit: number; offset: number }) {
    return this.repo.adminListRequests(q);
  }

  async adminGetRequest(id: string) {
    const req = await this.repo.adminGetRequest(id);
    if (!req) throw new NotFoundException("KYC request not found");
    const docs = await this.repo.listDocuments(req.id);
    return { request: req, documents: docs };
  }

  async adminReview(
    audit: AuditCtx,
    input: { kycRequestId: string; reviewerId: string; decision: "approve" | "reject"; rejectionReason?: string },
  ) {
    const row = await this.repo.adminReview({
      kycRequestId: input.kycRequestId,
      reviewerId: input.reviewerId,
      decision: input.decision,
      rejectionReason: input.rejectionReason?.trim() ? input.rejectionReason.trim() : null,
    });

    if (!row) throw new NotFoundException("KYC request not found or not reviewable");

    if (input.decision === "approve") {
  await this.vendorStatus.changeStatus({
    vendorId: row.vendor_id,
    toStatus: "active",
    actorType: "system",
    actorId: "kyc-approval",
    reasonCode: "kyc_approved",
    reason: "Auto activation after KYC approval",
  });
}

    await this.audit.write(
      {
        action:
          input.decision === "approve"
            ? AUDIT_ACTIONS.vendor.kyc.approved
            : AUDIT_ACTIONS.vendor.kyc.rejected,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor_kyc_request",
        targetId: row.id,
        meta: { vendorId: row.vendor_id },
      },
      this.auditCtx(audit),
    );

    return row;
  }

  async adminDocumentViewUrl(audit: AuditCtx, docId: string) {
    const doc = await this.repo.getDocument(docId);
    if (!doc) throw new NotFoundException("Document not found");

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.kyc.asset_accessed,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor_kyc_document",
        targetId: doc.id,
        meta: { vendorId: doc.vendor_id, docType: doc.doc_type },
      },
      this.auditCtx(audit),
    );

    return this.storage.presignGet({ storageKey: doc.storage_key });
  }
}