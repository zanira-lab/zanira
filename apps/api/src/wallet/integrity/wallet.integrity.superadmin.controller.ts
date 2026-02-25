// apps/api/src/wallet/integrity/wallet.integrity.superadmin.controller.ts
import { Controller, Get, Query, Req } from "@nestjs/common";

import { auditFromReq, assertAdmin } from "../wallet.http";
import { IntegrityService } from "./integrity.service";
import { IntegrityListQuerySchema, SuperAdminViewKeySchema } from "./integrity.schemas";

/**
 * SUPER_ADMIN-only surface (Tier3 operational views).
 * Path: /api/admin/wallet/integrity/super/*
 *
 * NOTE:
 * - Still requires admin auth
 * - Also requires SUPER_ADMIN role in service
 */
@Controller("admin/wallet/integrity/super")
export class WalletIntegritySuperAdminController {
  constructor(private readonly integrity: IntegrityService) {}

  /**
   * Generic endpoint for tier3 views (still whitelisted).
   * Example: /admin/wallet/integrity/super/view?key=ADMIN_AUDIT_GAPS&limit=100
   */
  @Get("view")
  async view(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");

    const q = IntegrityListQuerySchema.parse(query);
    const key = SuperAdminViewKeySchema.parse(query.key);

    return this.integrity.superAdminList(key, req.user, q);
  }

  // Friendly aliases (optional)

  @Get("admin-audit-gaps")
  async adminAuditGaps(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.superAdminList("ADMIN_AUDIT_GAPS", req.user, q);
  }

  @Get("accounting-journal-mirror")
  async accountingJournalMirror(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.superAdminList("ACCOUNTING_JOURNAL_MIRROR", req.user, q);
  }

  @Get("negative-or-invalid")
  async negativeOrInvalid(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.superAdminList("NEGATIVE_OR_INVALID", req.user, q);
  }

  @Get("vendor-held-queue")
  async vendorHeldQueue(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.superAdminList("VENDOR_HELD_QUEUE", req.user, q);
  }

  @Get("vendor-payout-policy")
  async vendorPayoutPolicy(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.superAdminList("VENDOR_PAYOUT_POLICY", req.user, q);
  }
}