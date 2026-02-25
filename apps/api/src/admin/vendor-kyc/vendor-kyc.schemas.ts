import { z } from "zod";

export const KycStatusSchema = z.enum(["pending", "approved", "rejected"]);

export const ListKycQuerySchema = z.object({
  status: KycStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().optional(), // createdAt cursor
});

export const DecideSchema = z.object({
  note: z.string().trim().min(2).max(1000).optional(),
});
