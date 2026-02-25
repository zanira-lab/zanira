// apps/api/src/auth/admin-invite/admin-invite.schemas.ts
import { z } from "zod";

export const AdminInviteStartSchema = z.object({
  email: z.string().trim().email().max(254),
});

export const AdminInviteCompleteSchema = z.object({
  token: z.string().trim().min(20).max(2048),
  password: z.string().min(12).max(200),
  totpCode: z.string().trim().regex(/^\d{6}$/),
});
