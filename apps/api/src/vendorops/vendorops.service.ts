// apps/api/src/vendorops/vendorops.service.ts
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import { VendorOpsRepo } from "./vendorops.repo";
import { AuditService } from "../audit/audit.service";
import { AUDIT_ACTIONS } from "../audit/audit.taxonomy";

export type AuditCtx = {
  actorType: "vendor" | "admin" | "system";
  actorId: string;
  requestId?: string;
  ip?: string;
  ua?: string;
};

@Injectable()
export class VendorOpsService {
  constructor(
    private readonly repo: VendorOpsRepo,
    private readonly audit: AuditService,
  ) {}

  // --------------------------------------------------
  // Vendor (Self)
  // --------------------------------------------------

  async getOrNullByOwner(ownerUserId: string) {
    return this.repo.getVendorByOwner(ownerUserId);
  }

  async requireVendorByOwner(ownerUserId: string) {
    const v = await this.repo.getVendorByOwner(ownerUserId);
    if (!v) {
      throw new NotFoundException("Vendor profile not found. Run bootstrap.");
    }
    return v;
  }

  async bootstrapVendor(
    audit: AuditCtx,
    input: {
      ownerUserId: string;
      businessName: string;
      displayName: string;
      phoneE164?: string | null;
      email?: string | null;
      countryCode?: string | null;
    },
  ) {
    const existing = await this.repo.getVendorByOwner(input.ownerUserId);
    if (existing) return existing;

    const v = await this.repo.createVendor(input);
    await this.repo.ensureFeatures(v.id);

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.profile.created,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor",
        targetId: v.id,
        meta: { status: v.status },
      },
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return v;
  }

  async patchMe(
    audit: AuditCtx,
    ownerUserId: string,
    patch: { displayName?: string; phoneE164?: string; email?: string },
  ) {
    const v = await this.repo.patchVendorByOwner(ownerUserId, {
      displayName: patch.displayName ?? null,
      phoneE164: patch.phoneE164 ?? null,
      email: patch.email ?? null,
    });

    if (!v) throw new NotFoundException("Vendor profile not found");

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.profile.updated,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor",
        targetId: v.id,
        meta: {},
      },
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return v;
  }

  // --------------------------------------------------
  // KYC
  // --------------------------------------------------

  async submitKyc(audit: AuditCtx, ownerUserId: string) {
    const v = await this.requireVendorByOwner(ownerUserId);

    if (String(v.status).toLowerCase() === "rejected") {
      throw new ForbiddenException("Vendor is rejected");
    }

    const k = await this.repo.createSubmittedKyc(v.id);

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.kyc.submitted,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor_kyc_request",
        targetId: k.id,
        meta: { vendorId: v.id },
      },
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return k;
  }

  async getMyKyc(ownerUserId: string) {
    const v = await this.requireVendorByOwner(ownerUserId);
    return this.repo.getLatestKyc(v.id);
  }

  // --------------------------------------------------
  // Features
  // --------------------------------------------------

  async getMyFeatures(ownerUserId: string) {
    const v = await this.requireVendorByOwner(ownerUserId);
    await this.repo.ensureFeatures(v.id);
    return this.repo.getFeatures(v.id);
  }

  async adminPatchFeatures(
    audit: AuditCtx,
    vendorId: string,
    patch: {
      sponsoredSearch?: boolean;
      marketingBoost?: boolean;
      platformFulfillment?: boolean;
      fastPayout?: boolean;
    },
  ) {
    await this.repo.ensureFeatures(vendorId);

    const row = await this.repo.adminPatchFeatures(vendorId, patch);
    if (!row) throw new NotFoundException("Vendor features not found");

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.feature.updated,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor",
        targetId: vendorId,
        meta: { patch },
      },
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return row;
  }

  // --------------------------------------------------
  // API Keys
  // --------------------------------------------------

  async listMyApiKeys(ownerUserId: string) {
    const v = await this.requireVendorByOwner(ownerUserId);
    return this.repo.listApiKeys(v.id);
  }

  async createMyApiKey(
    audit: AuditCtx,
    ownerUserId: string,
    name: string,
  ) {
    const v = await this.requireVendorByOwner(ownerUserId);
    const out = await this.repo.createApiKey(v.id, name);

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.apikey.created,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor_api_key",
        targetId: out.apiKey.id,
        meta: {
          vendorId: v.id,
          keyPrefix: out.apiKey.key_prefix,
        },
      },
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return out; // includes rawKey ONCE
  }

  async revokeMyApiKey(
    audit: AuditCtx,
    ownerUserId: string,
    apiKeyId: string,
  ) {
    const v = await this.requireVendorByOwner(ownerUserId);

    const row = await this.repo.revokeApiKey(v.id, apiKeyId);
    if (!row) {
      throw new NotFoundException("API key not found or already revoked");
    }

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.apikey.revoked,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor_api_key",
        targetId: row.id,
        meta: {
          vendorId: v.id,
          keyPrefix: row.key_prefix,
        },
      },
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return row;
  }

  // --------------------------------------------------
  // Webhooks
  // --------------------------------------------------

  async listMyWebhooks(ownerUserId: string) {
    const v = await this.requireVendorByOwner(ownerUserId);
    return this.repo.listWebhooks(v.id);
  }

  async createMyWebhook(
    audit: AuditCtx,
    ownerUserId: string,
    url: string,
  ) {
    const v = await this.requireVendorByOwner(ownerUserId);
    const out = await this.repo.createWebhook(v.id, url);

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.webhook.created,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor_webhook",
        targetId: out.webhook.id,
        meta: { vendorId: v.id },
      },
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return out; // secret returned once
  }

  async patchMyWebhook(
    audit: AuditCtx,
    ownerUserId: string,
    webhookId: string,
    patch: { url?: string; status?: "active" | "disabled" },
  ) {
    const v = await this.requireVendorByOwner(ownerUserId);

    const row = await this.repo.patchWebhook(v.id, webhookId, {
      url: patch.url ?? null,
      status: patch.status ?? null,
    });

    if (!row) throw new NotFoundException("Webhook not found");

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.webhook.updated,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor_webhook",
        targetId: row.id,
        meta: { status: row.status },
      },
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return row;
  }

  async deleteMyWebhook(
    audit: AuditCtx,
    ownerUserId: string,
    webhookId: string,
  ) {
    const v = await this.requireVendorByOwner(ownerUserId);

    const id = await this.repo.deleteWebhook(v.id, webhookId);
    if (!id) throw new NotFoundException("Webhook not found");

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.webhook.deleted,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor_webhook",
        targetId: id,
        meta: {},
      },
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return { id };
  }

  // --------------------------------------------------
  // Admin
  // --------------------------------------------------

  adminListVendors(q: { status?: string; limit: number; offset: number }) {
    return this.repo.adminListVendors(q);
  }

  async adminSetVendorStatus(
    audit: AuditCtx,
    vendorId: string,
    status: string,
  ) {
    const row = await this.repo.adminSetVendorStatus(vendorId, status);
    if (!row) throw new NotFoundException("Vendor not found");

    await this.audit.write(
      {
        action: AUDIT_ACTIONS.vendor.profile.status_changed,
        actorType: audit.actorType,
        actorId: audit.actorId,
        targetType: "vendor",
        targetId: vendorId,
        meta: { status },
      },
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return row;
  }

  adminListKyc(q: { status?: string; limit: number; offset: number }) {
    return this.repo.adminListKyc(q);
  }

  async adminReviewKyc(
    audit: AuditCtx,
    input: {
      kycId: string;
      reviewerId: string;
      decision: "approve" | "reject";
      rejectionReason?: string;
    },
  ) {
    const row = await this.repo.adminReviewKyc({
      kycId: input.kycId,
      reviewerId: input.reviewerId,
      decision: input.decision,
      rejectionReason: input.rejectionReason ?? null,
    });

    if (!row) {
      throw new NotFoundException("KYC request not found or not reviewable");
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
      { ip: audit.ip, ua: audit.ua, requestId: audit.requestId },
    );

    return row;
  }
}