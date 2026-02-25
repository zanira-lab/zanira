// apps/api/src/wallet/wallet.http.ts
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { Request } from "express";

import type { AuditCtx } from "./wallet.types";

type AnyReq = Request & { session?: any; user?: any };

export function getCustomerId(req: AnyReq): string {
  const id =
    req.session?.customerId ||
    req.session?.userId ||
    req.user?.id ||
    req.user?.sub ||
    "";
  if (!id) throw new BadRequestException("Missing customer session");
  return String(id);
}

export function getAdminId(req: AnyReq): string {
  const id =
    req.session?.adminId ||
    req.session?.userId ||
    req.user?.id ||
    req.user?.sub ||
    "";
  if (!id) throw new BadRequestException("Missing admin session");
  return String(id);
}

export function assertAdmin(req: AnyReq) {
  const role = String(req.session?.role || req.user?.role || "");
  const isAdmin = role === "admin" || role === "super_admin" || Boolean(req.session?.isAdmin);
  if (!isAdmin) throw new ForbiddenException("Admin only");
}

export function auditFromReq(req: AnyReq, actorType: AuditCtx["actorType"]): AuditCtx {
  return {
    actorType,
    actorId: actorType === "admin" ? (req.session?.adminId || req.session?.userId || req.user?.id) : (req.session?.customerId || req.session?.userId || req.user?.id),
    requestId: String((req.headers["x-request-id"] as string) || req.session?.requestId || ""),
    ip: String((req.headers["x-forwarded-for"] as string) || req.ip || ""),
    ua: String((req.headers["user-agent"] as string) || ""),
  };
}
