// apps/api/src/wallet/debts/wallet.debts.admin.controller.ts
import { Body, Controller, Get, Post, Query, Req } from "@nestjs/common";

import { PERM } from "../../security/rbac/permissions";
import { DebtsService } from "./debts.service";
import {
  AdminDebtCloseBodyZ,
  AdminDebtWriteoffBodyZ,
  AdminListDebtsQueryZ,
} from "./debts.schemas";

import { assertAdmin, auditFromReq } from "../wallet.http";

function requirePerm(req: any, perm: string) {
  const perms: string[] = req?.user?.perms ?? req?.user?.permissions ?? [];
  if (!Array.isArray(perms) || !perms.includes(perm)) throw new Error("FORBIDDEN");
}

@Controller("/admin/wallet/debts")
export class WalletDebtsAdminController {
  constructor(private readonly debts: DebtsService) {}

  @Get("/")
  async listDebtsForOwner(@Req() req: any, @Query() query: any) {
    assertAdmin(req);
    requirePerm(req, PERM.WALLET_DEBTS_ADMIN_READ);

    const q = AdminListDebtsQueryZ.parse(query);
    const audit = auditFromReq(req as any, "admin");

    return this.debts.adminListDebtsForOwner(
      { actorType: "admin", actorId: String(audit.actorId) },
      q.ownerId,
      {
        limit: q.limit,
        before: q.before,
        currency: q.currency,
        status: q.status,
      },
    );
  }

  @Post("/writeoff")
  async writeoff(@Req() req: any, @Body() body: any) {
    assertAdmin(req);
    requirePerm(req, PERM.WALLET_DEBTS_ADMIN_WRITE);

    const input = AdminDebtWriteoffBodyZ.parse(body);
    const audit = auditFromReq(req as any, "admin");

    return this.debts.adminWriteoff(
      { actorType: "admin", actorId: String(audit.actorId) },
      { debtId: input.debtId, reason: input.reason },
    );
  }

  @Post("/close")
  async close(@Req() req: any, @Body() body: any) {
    assertAdmin(req);
    requirePerm(req, PERM.WALLET_DEBTS_ADMIN_WRITE);

    const input = AdminDebtCloseBodyZ.parse(body);
    const audit = auditFromReq(req as any, "admin");

    return this.debts.adminClose(
      { actorType: "admin", actorId: String(audit.actorId) },
      { debtId: input.debtId, reason: input.reason },
    );
  }
}

// Compatibility export if your wrapper file imports this name:
export { WalletDebtsAdminController as AdminWalletDebtsController };