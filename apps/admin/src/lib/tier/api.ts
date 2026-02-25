import type { TierChangeAuditRow, TierChangeRequest, TierRules, Vendor, VendorTier } from "./types";
import { mockTierAudit, mockTierRequests, mockTierRules, mockVendors } from "./mock";

/**
 * Replace these mock calls with your real endpoints:
 * - GET /admin/vendors
 * - GET /admin/vendors/:id
 * - POST /admin/vendors/:id/tier-change
 * - GET /admin/vendors/tier-requests
 * - POST /admin/vendors/tier-requests/:id/approve|reject
 * - GET/PUT /admin/pricing/tier-rules
 * - GET /admin/audit/tier-changes
 */

export async function listVendors(): Promise<Vendor[]> {
  return mockVendors;
}

export async function getVendor(vendorId: string): Promise<Vendor | null> {
  return mockVendors.find(v => v.id === vendorId) ?? null;
}

export async function changeVendorTier(args: {
  vendorId: string;
  toTier: VendorTier;
  effectiveAt: string; // ISO
  reason: string;
  notifyVendor: boolean;
}): Promise<{ ok: true }> {
  // mock only
  console.log("changeVendorTier", args);
  return { ok: true };
}

export async function listTierRequests(): Promise<TierChangeRequest[]> {
  return mockTierRequests;
}

export async function decideTierRequest(args: {
  requestId: string;
  decision: "approve" | "reject" | "need_info";
  reason: string;
}): Promise<{ ok: true }> {
  console.log("decideTierRequest", args);
  return { ok: true };
}

export async function getTierRules(): Promise<TierRules> {
  return mockTierRules;
}

export async function updateTierRules(next: TierRules): Promise<{ ok: true }> {
  console.log("updateTierRules", next);
  return { ok: true };
}

export async function listTierAudit(): Promise<TierChangeAuditRow[]> {
  return mockTierAudit;
}
