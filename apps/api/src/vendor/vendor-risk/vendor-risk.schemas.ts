import { z } from "zod";

export const AdminVendorIdSchema = z.object({
  vendorId: z.string().uuid(),
}).strict();

export const AdminRiskRecomputeSchema = z.object({
  vendorId: z.string().uuid().optional(),
}).strict();

export const AdminRiskEventsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
}).strict();