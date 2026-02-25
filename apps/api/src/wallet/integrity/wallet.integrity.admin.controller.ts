// apps/api/src/wallet/integrity/wallet.integrity.admin.controller.ts
import { Controller, Get, Query, Req } from "@nestjs/common";

import { auditFromReq, assertAdmin } from "../wallet.http";
import { IntegrityService } from "./integrity.service";
import { IntegrityListQuerySchema } from "./integrity.schemas";

/**
 * Standard admin surface (Tier1 + Tier2 only).
 * Path: /api/admin/wallet/integrity/*
 */
@Controller("admin/wallet/integrity")
export class WalletIntegrityAdminController {
  constructor(private readonly integrity: IntegrityService) {}

  @Get("reconciliation")
  async walletReconciliation(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    const audit = auditFromReq(req as any, "admin"); // matches your current signature (2 args)
    const q = IntegrityListQuerySchema.parse(query);

    // Hook: if you have a DB audit function, call it here (optional)
    // await this.auditRepo.write(audit, "wallet.integrity.read", { view: "v_wallet_reconciliation" });

    return this.integrity.adminList("WALLET_RECONCILIATION", req.user, q);
  }

  @Get("reconciliation/mismatches")
  async walletReconciliationMismatches(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("WALLET_RECONCILIATION_MISMATCHES", req.user, q);
  }

  @Get("provider-event-ledger/mismatches")
  async providerEventLedgerMismatches(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("PROVIDER_EVENT_LEDGER_MISMATCHES", req.user, q);
  }

  @Get("ledger/topups-without-provider-event")
  async ledgerTopupsWithoutProviderEvent(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("LEDGER_TOPUPS_WITHOUT_PROVIDER_EVENT", req.user, q);
  }

  @Get("accounts/issues")
  async accountIntegrityIssues(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("ACCOUNT_INTEGRITY_ISSUES", req.user, q);
  }

  // Tier2 — debts/cashback reconciliation
  @Get("debts/reconciliation")
  async debtReconciliation(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("DEBT_RECONCILIATION", req.user, q);
  }

  @Get("debts/issues")
  async debtReconciliationIssues(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("DEBT_RECONCILIATION_ISSUES", req.user, q);
  }

  @Get("cashback/reconciliation")
  async cashbackReconciliation(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("CASHBACK_RECONCILIATION", req.user, q);
  }

  @Get("cashback/pending-due")
  async cashbackPendingDue(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("CASHBACK_PENDING_DUE", req.user, q);
  }

  @Get("cashback/pending-amount-mismatch")
  async cashbackPendingAmountMismatch(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("CASHBACK_PENDING_AMOUNT_MISMATCH", req.user, q);
  }

  @Get("cashback/granted-without-pending")
  async cashbackGrantedWithoutPending(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("CASHBACK_GRANTED_WITHOUT_PENDING", req.user, q);
  }

  @Get("cashback/voided-but-granted")
  async cashbackVoidedButGranted(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("CASHBACK_VOIDED_BUT_GRANTED", req.user, q);
  }

  @Get("cashback/ledger-vs-reward-grants")
  async cashbackLedgerVsRewardGrants(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    auditFromReq(req as any, "admin");
    const q = IntegrityListQuerySchema.parse(query);
    return this.integrity.adminList("CASHBACK_LEDGER_VS_REWARD_GRANTS", req.user, q);
  }
}