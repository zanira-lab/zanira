import { z } from "zod";

export const IsoDateSchema = z
  .string()
  .trim()
  .refine((s) => !Number.isNaN(Date.parse(s)), "Invalid ISO date");

export const AuditSortSchema = z.enum(["createdAt_desc", "createdAt_asc"]);

export const AuditSearchSchema = z.object({
  // free text search across action + actor email (if join enabled)
  q: z.string().trim().max(200).optional(),

  action: z.string().trim().max(120).optional(),
  actorId: z.string().trim().max(80).optional(),
  actorEmail: z.string().trim().toLowerCase().max(254).optional(),

  // ISO strings
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),

  // pagination
  limit: z.number().int().min(1).max(200).optional(),
  cursor: z.string().trim().max(1000).optional(),

  sort: AuditSortSchema.optional(),
});

export type AuditSearchInput = z.infer<typeof AuditSearchSchema>;

export type AuditRow = {
  id: string;
  createdAt: string; // ISO
  action: string;
  actorId: string | null;
  meta: unknown;

  // optional join fields
  actorEmail?: string | null;
  actorUserType?: string | null;
};

export type AuditSearchResult = {
  items: AuditRow[];
  nextCursor: string | null;
};
