import { z } from "zod";

export const TimeseriesQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(180).default(30),
}).strict();

export const AlertsQuerySchema = z.object({
  status: z.enum(["unread", "read", "dismissed"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(50_000).default(0),
}).strict();