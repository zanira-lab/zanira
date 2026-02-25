// apps/api/src/vendorops/vendorops.schemas.ts
import { z } from "zod";

export const VendorBootstrapSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  displayName: z.string().trim().min(2).max(120),
  phoneE164: z.string().trim().min(6).max(32).optional(),
  email: z.string().trim().email().max(160).optional(),
  countryCode: z.string().trim().min(2).max(4).optional(),
});

export const VendorPatchSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  phoneE164: z.string().trim().min(6).max(32).optional(),
  email: z.string().trim().email().max(160).optional(),
});

export const KycSubmitSchema = z.object({
  submit: z.literal(true),
});

export const ApiKeyCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
});

export const WebhookCreateSchema = z.object({
  url: z.string().trim().url().max(500),
});

export const WebhookPatchSchema = z.object({
  url: z.string().trim().url().max(500).optional(),
  status: z.enum(["active", "disabled"]).optional(),
});

// ---------------- Admin ----------------

export const AdminVendorListSchema = z.object({
  status: z.enum(["pending", "active", "suspended", "rejected"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(50_000).default(0),
});

export const AdminVendorStatusSchema = z.object({
  status: z.enum(["pending", "active", "suspended", "rejected"]),
  reason: z.string().trim().max(300).optional(),
});

export const AdminKycListSchema = z.object({
  status: z.enum(["draft", "submitted", "approved", "rejected"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(50_000).default(0),
});

export const AdminKycReviewSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  rejectionReason: z.string().trim().max(300).optional(),
});

export const AdminVendorFeaturesSchema = z.object({
  sponsoredSearch: z.boolean().optional(),
  marketingBoost: z.boolean().optional(),
  platformFulfillment: z.boolean().optional(),
  fastPayout: z.boolean().optional(),
});