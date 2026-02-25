import { z } from "zod";

export const VendorStatusSchema = z.enum([
  "pending",
  "active",
  "rejected",
  "suspended",
  "frozen",
  "archived",
  "deleted",
]);

export const AdminSetVendorStatusSchema = z.object({
  toStatus: VendorStatusSchema,
  reasonCode: z.string().trim().max(64).optional(),
  reason: z.string().trim().max(300).optional(),
}).strict();

export type AdminSetVendorStatusBody = z.infer<typeof AdminSetVendorStatusSchema>;

export const AdminRaiseVendorSignalSchema = z.object({
  vendorId: z.string().uuid(),
  signalType: z.enum(["fraud","chargeback","abuse","kyc","payment","policy"]),
  severity: z.number().int().min(1).max(100),
  code: z.string().trim().max(64).optional(),
  message: z.string().trim().max(300).optional(),
  meta: z.any().optional(),
}).strict();

export type AdminRaiseVendorSignalBody = z.infer<typeof AdminRaiseVendorSignalSchema>;