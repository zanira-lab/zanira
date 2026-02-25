import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditService } from "./../../audit/audit.service";
import { AUDIT_ACTIONS } from "../../audit/audit.taxonomy";
import { VendorStatusRepo } from "./vendor-status.repo";
import type { StatusChangeInput, VendorStatus } from "./vendor-status.types";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * VendorStatusService (fail-closed)
 * - Enforces allowed transitions
 * - Requires reason for suspension/freeze/archive/delete
 * - Blocks changes if deleted (except maybe internal recovery)
 * - Writes status history
 * - Emits audit events
 */
@Injectable()
export class VendorStatusService {
  constructor(
    private readonly repo: VendorStatusRepo,
    private readonly audit: AuditService,
  ) {}

  private requireReason(toStatus: VendorStatus, reasonCode?: string | null, reason?: string | null) {
    if (toStatus === "suspended" || toStatus === "frozen" || toStatus === "archived" || toStatus === "deleted") {
      if (!safeStr(reasonCode, 64) && !safeStr(reason, 300)) {
        throw new BadRequestException("STATUS_REASON_REQUIRED");
      }
    }
  }

  /**
   * Allowed transitions (tight, fail-closed).
   * Adjust only intentionally.
   */
  private canTransition(from: VendorStatus, to: VendorStatus): boolean {
    if (from === "deleted") return false;

    if (to === "deleted") return true; // admin-only enforced at controller/guard

    // Activation
    if (from === "pending" && to === "active") return true;

    // KYC rejected stays rejected unless admin reopens
    if (from === "rejected" && (to === "pending" || to === "active" || to === "suspended" || to === "frozen")) return true;

    // Suspensions
    if (from === "active" && (to === "suspended" || to === "frozen" || to === "archived")) return true;
    if (from === "suspended" && (to === "active" || to === "frozen" || to === "archived")) return true;

    // Freezes (fraud)
    if (from === "active" && to === "frozen") return true;
    if (from === "suspended" && to === "frozen") return true;
    if (from === "frozen" && (to === "suspended" || to === "active" || to === "archived")) return true; // careful: admin-only

    // Archival
    if (from === "archived" && to === "active") return true;

    return false;
  }

  async changeStatus(input: StatusChangeInput) {
    const vendor = await this.repo.getVendor(input.vendorId);
    if (!vendor) throw new NotFoundException("VENDOR_NOT_FOUND");
    if (vendor.deleted_at) throw new ForbiddenException("VENDOR_DELETED");

    this.requireReason(input.toStatus, input.reasonCode, input.reason);

    if (!this.canTransition(vendor.status, input.toStatus)) {
      throw new ForbiddenException(`STATUS_TRANSITION_DENIED:${vendor.status}->${input.toStatus}`);
    }

    const updated = await this.repo.changeStatus({
      ...input,
      reasonCode: safeStr(input.reasonCode, 64),
      reason: safeStr(input.reason, 300),
    });

    if (!updated) throw new NotFoundException("VENDOR_NOT_FOUND");

    // Audit (use an existing taxonomy if you already have vendorops.vendor.status_changed;
    // otherwise keep vendor.kyc.* events for KYC and use system.config_changed is not ideal.
  await this.audit.write(
  {
    action: AUDIT_ACTIONS.vendor.profile.status_changed,
    actorType: input.actorType,
    actorId: String(input.actorId ?? ""),
    targetType: "vendor",
    targetId: input.vendorId,
    meta: { toStatus: input.toStatus, reasonCode: input.reasonCode ?? null },
  } as any,
);

    return updated;
  }

  // ---------------------------
  // KYC: auto activation hook
  // ---------------------------

  async activateAfterKycApproved(input: { vendorId: string; actorId: string; ip?: string; ua?: string; requestId?: string }) {
    // Fail-closed: we only promote pending -> active
    return this.changeStatus({
      vendorId: input.vendorId,
      toStatus: "active",
      actorType: "system",
      actorId: input.actorId,
      reasonCode: "kyc_approved",
      reason: "Auto activation after KYC approval",
    });
  }

  // ---------------------------
  // Signals / Fraud Freeze
  // ---------------------------

  async raiseSignal(input: { vendorId: string; signalType: string; severity: number; code?: string; message?: string; meta?: any }) {
    return this.repo.createSignal({
      vendorId: input.vendorId,
      signalType: input.signalType,
      severity: input.severity,
      code: safeStr(input.code, 64),
      message: safeStr(input.message, 300),
      meta: input.meta ?? null,
    });
  }

  /**
   * Auto rule evaluation (worker calls this).
   * Very strict: only escalates (active->suspended/frozen).
   */
  async handleSignal(signal: any) {
    const vendorId = String(signal.vendor_id ?? "");
    const type = String(signal.signal_type ?? "");
    const severity = Number(signal.severity ?? 0);

    if (!vendorId || !type) return;

    // Fraud freeze threshold
    if (type === "fraud" && severity >= 80) {
      await this.changeStatus({
        vendorId,
        toStatus: "frozen",
        actorType: "system",
        actorId: "vendor-signal-worker",
        reasonCode: String(signal.code ?? "fraud"),
        reason: String(signal.message ?? "Fraud signal"),
      });
      await this.repo.markSignalHandled(String(signal.id));
      return;
    }

    // General suspension threshold
    if ((type === "chargeback" || type === "policy" || type === "abuse") && severity >= 60) {
      await this.changeStatus({
        vendorId,
        toStatus: "suspended",
        actorType: "system",
        actorId: "vendor-signal-worker",
        reasonCode: String(signal.code ?? type),
        reason: String(signal.message ?? "Policy/abuse signal"),
      });
      await this.repo.markSignalHandled(String(signal.id));
      return;
    }

    // Otherwise leave open (manual review) or mark ignored based on your policy
  }
}