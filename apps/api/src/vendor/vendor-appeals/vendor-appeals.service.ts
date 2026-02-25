import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { VendorPolicyService } from "../vendor-policy/vendor-policy.service";
import { VendorStatusService } from "../vendor-status/vendor-status.service";
import { AuditService } from "../../audit/audit.service";
import { VendorAppealsRepo } from "./vendor-appeals.repo";

function safeStr(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

@Injectable()
export class VendorAppealsService {
  constructor(
    private readonly repo: VendorAppealsRepo,
    private readonly policy: VendorPolicyService,
    private readonly vendorStatus: VendorStatusService,
    private readonly audit: AuditService,
  ) {}

  async vendorCreateAppeal(ownerUserId: string, input: { type: "unsuspend" | "unfreeze"; reason: string; evidence: any }) {
    const v = await this.repo.getVendorByOwner(ownerUserId);
    if (!v) throw new NotFoundException("VENDOR_NOT_FOUND");

    // Fail-closed: only allow appropriate appeal type for current status
    const st = String(v.status ?? "");
    if (input.type === "unsuspend" && st !== "suspended") throw new ForbiddenException("APPEAL_TYPE_NOT_ALLOWED");
    if (input.type === "unfreeze" && st !== "frozen") throw new ForbiddenException("APPEAL_TYPE_NOT_ALLOWED");

    const openLimit = await this.policy.getNumber("appeals.open.limit", { min: 0, max: 5 });
    const openCount = await this.repo.countOpenAppeals(v.id);
    if (openCount >= openLimit) throw new ForbiddenException("APPEALS_OPEN_LIMIT");

    // Optional cooldown (simple: check latest appeal time)
    const cooldownHours = await this.policy.getNumber("appeals.cooldown.hours", { min: 0, max: 24 * 365 });
    const latest = await this.repo.getLatestAppeal(v.id);
    if (latest?.created_at && cooldownHours > 0) {
      const createdAt = new Date(String(latest.created_at)).getTime();
      const now = Date.now();
      const diffHours = (now - createdAt) / (1000 * 60 * 60);
      if (diffHours < cooldownHours) throw new ForbiddenException("APPEALS_COOLDOWN_ACTIVE");
    }

    const reason = safeStr(input.reason, 800);
    if (!reason || reason.length < 10) throw new BadRequestException("APPEAL_REASON_REQUIRED");

    const row = await this.repo.createAppeal({
      vendorId: v.id,
      type: input.type,
      reason,
      evidence: input.evidence ?? {},
      createdByUserId: ownerUserId,
    });

    await this.audit.write({
      action: "v1.vendor.appeal.created" as any,
      actorType: "vendor",
      actorId: ownerUserId,
      targetType: "vendor_appeal",
      targetId: row.id,
      meta: { vendorId: v.id, type: input.type },
    } as any);

    return row;
  }

  async vendorCancelAppeal(ownerUserId: string, appealId: string, note?: string | null) {
    const v = await this.repo.getVendorByOwner(ownerUserId);
    if (!v) throw new NotFoundException("VENDOR_NOT_FOUND");

    const row = await this.repo.cancelAppeal({
      id: appealId,
      vendorId: v.id,
      note: safeStr(note, 300),
      actorId: ownerUserId,
    });
    if (!row) throw new NotFoundException("APPEAL_NOT_CANCELLABLE");
    return row;
  }

  async vendorListMyAppeals(ownerUserId: string) {
    const v = await this.repo.getVendorByOwner(ownerUserId);
    if (!v) throw new NotFoundException("VENDOR_NOT_FOUND");
    return this.repo.listMyAppeals(v.id, 100);
  }

  // ------------------- Admin -------------------

  adminList(q: { status?: any; limit: number; offset: number }) {
    return this.repo.adminList(q);
  }

  async adminGetOne(id: string) {
    const row = await this.repo.getAppeal(id);
    if (!row) throw new NotFoundException("APPEAL_NOT_FOUND");
    const events = await this.repo.listAppealEvents(id);
    return { appeal: row, events };
  }

  async adminDecide(adminId: string, input: { id: string; decision: "approve" | "reject"; decisionReason?: string | null }) {
    const row = await this.repo.adminDecide({
      id: input.id,
      decision: input.decision,
      reviewerId: adminId,
      decisionReason: safeStr(input.decisionReason, 500),
    });
    if (!row) throw new NotFoundException("APPEAL_NOT_REVIEWABLE");

    // If approved: reverse status safely (fail-closed transitions still apply)
    if (input.decision === "approve") {
      const to = row.type === "unsuspend" ? "active" : "suspended"; // unfreeze -> suspended (safer) or active if you want
      await this.vendorStatus.changeStatus({
        vendorId: String(row.vendor_id),
        toStatus: to as any,
        actorType: "admin",
        actorId: adminId,
        reasonCode: "appeal_approved",
        reason: `Appeal approved (${row.type})`,
      });
    }

    await this.audit.write({
      action: "v1.vendor.appeal.reviewed" as any,
      actorType: "admin",
      actorId: adminId,
      targetType: "vendor_appeal",
      targetId: row.id,
      meta: { vendorId: row.vendor_id, decision: input.decision },
    } as any);

    return row;
  }
}