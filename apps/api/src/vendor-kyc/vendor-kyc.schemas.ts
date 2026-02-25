// apps/api/src/vendor-kyc/vendor-kyc.schemas.ts
import { z } from "zod";

export const KycDocTypeSchema = z.enum([
  "id_front",
  "id_back",
  "selfie",
  "business_license",
  "proof_of_address",
]);

export const KycUploadSlotSchema = z
  .object({
    docType: KycDocTypeSchema,
    contentType: z.enum(["image/jpeg", "image/png", "application/pdf"]),
    fileName: z.string().trim().min(1).max(180).optional(),
  })
  .strict();

export type KycUploadSlotBody = z.infer<typeof KycUploadSlotSchema>;

export const KycConfirmUploadSchema = z
  .object({
    storageKey: z.string().trim().min(10).max(512),
    docType: KycDocTypeSchema,

    // optional integrity (recommended)
    sha256: z.string().trim().regex(/^[a-f0-9]{64}$/i).optional(),

    // keep filename for admin UI
    fileName: z.string().trim().min(1).max(180).optional(),
  })
  .strict();

export type KycConfirmUploadBody = z.infer<typeof KycConfirmUploadSchema>;

export const AdminKycListSchema = z
  .object({
    status: z.enum(["draft", "submitted", "approved", "rejected"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(50_000).default(0),
  })
  .strict();

export type AdminKycListQuery = z.infer<typeof AdminKycListSchema>;

export const AdminKycReviewSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    rejectionReason: z.string().trim().max(300).optional(),
  })
  .strict();

export type AdminKycReviewBody = z.infer<typeof AdminKycReviewSchema>;