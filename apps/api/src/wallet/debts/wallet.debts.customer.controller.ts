// apps/api/src/wallet/debts/wallet.debts.customer.controller.ts
import { Controller, Get, Query, Req } from "@nestjs/common";

import { PERM } from "../../security/rbac/permissions";
import { DebtsService } from "./debts.service";
import {
  CustomerListDebtReconciliationQueryZ,
  CustomerListDebtsQueryZ,
} from "./debts.schemas";

// These helpers already exist in your wallet codebase per screenshots
import { auditFromReq, getCustomerId } from "../wallet.http";

function requirePerm(req: any, perm: string) {
  const perms: string[] = req?.user?.perms ?? req?.user?.permissions ?? [];
  if (!Array.isArray(perms) || !perms.includes(perm)) throw new Error("FORBIDDEN");
}

@Controller("/customer/wallet/debts")
export class WalletDebtsCustomerController {
  constructor(private readonly debts: DebtsService) {}

  @Get("/")
  async listMyDebts(@Req() req: any, @Query() query: any) {
    requirePerm(req, PERM.WALLET_DEBTS_READ_SELF);

    const customerId = getCustomerId(req);
    const q = CustomerListDebtsQueryZ.parse(query);

    const audit = auditFromReq(req as any, "customer");
    // enforce actorId matches authenticated subject
    if (!audit?.actorId || audit.actorId !== customerId) {
      // If your auditFromReq already uses customerId, this will never trigger.
      throw new Error("AUTH_SUBJECT_MISMATCH");
    }

    return this.debts.listMyDebts({ actorType: "customer", actorId: customerId }, q);
  }

  @Get("/reconciliation")
  async listMyDebtReconciliation(@Req() req: any, @Query() query: any) {
    requirePerm(req, PERM.WALLET_DEBTS_READ_SELF);

    const customerId = getCustomerId(req);
    const q = CustomerListDebtReconciliationQueryZ.parse(query);

    const audit = auditFromReq(req as any, "customer");
    if (!audit?.actorId || audit.actorId !== customerId) {
      throw new Error("AUTH_SUBJECT_MISMATCH");
    }

    return this.debts.listMyDebtReconciliation({ actorType: "customer", actorId: customerId }, q);
  }
}

// Compatibility export if your wrapper file imports this name:
export { WalletDebtsCustomerController as CustomerWalletDebtsController };