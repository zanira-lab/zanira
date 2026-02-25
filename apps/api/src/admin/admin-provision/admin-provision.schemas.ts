// apps/api/src/admin/admin-provision/admin-provision.schemas.ts
import { z } from "zod";

export const CreateAdminRequestSchema = z.object({
  firstName: z.string().trim().min(2).max(80),
  lastName: z.string().trim().min(2).max(80),
  // Optional: department/team
  department: z.string().trim().min(2).max(120).optional(),
});

export const ListAdminRequestsSchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().trim().optional(), // created_at cursor ISO
});

export const DecideAdminRequestSchema = z.object({
  note: z.string().trim().min(2).max(1000).optional(),
});
