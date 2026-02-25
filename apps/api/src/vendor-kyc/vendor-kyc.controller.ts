// apps/api/src/vendor-kyc/vendor-kyc.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";

import { SessionGuard } from "../security/guards/session.guard";
import { VendorOnlyGuard } from "../vendor/guards/vendor-only.guard";
import { AdminOnlyGuard } from "../admin/guards/admin-only.guard";

import { VendorKycService } from "./vendor-kyc.service";
import {
  KycUploadSlotSchema,
  KycConfirmUploadSchema,
  AdminKycListSchema,
  AdminKycReviewSchema,
} from "./vendor-kyc.schemas";

type AuthedReq = Request & {
  auth?: { userId: string; userType: string; sid?: string };
};

function auditFromReq(req: AuthedReq, actorType: "vendor" | "admin") {
  return {
    actorType,
    actorId: String(req.auth?.userId ?? ""),
    requestId: String(req.auth?.sid ?? ""),
    ip: (req as any).ip,
    ua: String(req.headers["user-agent"] ?? ""),
  };
}

@Controller("vendor/kyc")
@UseGuards(SessionGuard, VendorOnlyGuard)
export class VendorKycController {
  constructor(private readonly svc: VendorKycService) {}

  /**
   * Create a presigned upload slot (direct-to-object-storage upload).
   * Vendor uploads file to putUrl, then calls /confirm.
   */
  @Post("upload-slot")
  uploadSlot(@Req() req: AuthedReq, @Body() body: unknown) {
    const input = KycUploadSlotSchema.parse(body);

    return this.svc.vendorRequestUploadSlot(
      auditFromReq(req, "vendor"),
      String(req.auth!.userId),
      {
        docType: input.docType,
        contentType: input.contentType,
        fileName: input.fileName ?? null,
      },
    );
  }

  /**
   * Confirm that a vendor uploaded a file to storage.
   * This creates the DB document record + enqueues validation scan.
   */
  @Post("confirm")
  confirm(@Req() req: AuthedReq, @Body() body: unknown) {
    const input = KycConfirmUploadSchema.parse(body);

    return this.svc.vendorConfirmUpload(
      auditFromReq(req, "vendor"),
      String(req.auth!.userId),
      {
        storageKey: input.storageKey,
        docType: input.docType,
        sha256: input.sha256,
        fileName: input.fileName ?? null,
      },
    );
  }
}

@Controller("admin/vendor/kyc")
@UseGuards(SessionGuard, AdminOnlyGuard)
export class AdminVendorKycController {
  constructor(private readonly svc: VendorKycService) {}

  @Get("requests")
  list(@Query() q: any) {
    const parsed = AdminKycListSchema.parse(q);
    return this.svc.adminListRequests(parsed);
  }

  @Get("requests/:id")
  getOne(@Param("id") id: string) {
    return this.svc.adminGetRequest(id);
  }

  @Post("requests/:id/review")
  review(@Req() req: AuthedReq, @Param("id") id: string, @Body() body: unknown) {
    const parsed = AdminKycReviewSchema.parse(body);

    return this.svc.adminReview(auditFromReq(req, "admin"), {
      kycRequestId: id,
      reviewerId: String(req.auth!.userId),
      decision: parsed.decision,
      rejectionReason: parsed.rejectionReason,
    });
  }

  /**
   * Admin: signed GET URL for a document (time-limited).
   * Access is audited.
   */
  @Post("documents/:docId/view-url")
  docViewUrl(@Req() req: AuthedReq, @Param("docId") docId: string) {
    return this.svc.adminDocumentViewUrl(auditFromReq(req, "admin"), docId);
  }
}