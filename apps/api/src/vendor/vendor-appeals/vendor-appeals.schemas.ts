import { z } from "zod";

export const VendorAppealCreateSchema = z.object({
  type: z.enum(["unsuspend", "unfreeze"]),
  reason: z.string().trim().min(10).max(800),
  evidence: z.any().optional(), // keep strict in UI; backend stores JSONB
}).strict();

export const VendorAppealCancelSchema = z.object({
  note: z.string().trim().max(300).optional(),
}).strict();

export const AdminAppealsListSchema = z.object({
  status: z.enum(["open", "approved", "rejected", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(50_000).default(0),
}).strict();

export const AdminAppealDecisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  decisionReason: z.string().trim().max(500).optional(),
}).strict();