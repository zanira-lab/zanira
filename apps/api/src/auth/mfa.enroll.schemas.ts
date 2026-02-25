import { z } from "zod";

export const TotpConfirmSchema = z.object({
  enrollId: z.string().min(10).max(200),
  code: z.string().trim().regex(/^\d{6,8}$/),
});

export const SmsEnrollStartSchema = z.object({
  // optional: allow user to provide phone here if not already saved
  phoneE164: z.string().trim().min(8).max(20).optional(),
});

export const SmsEnrollConfirmSchema = z.object({
  enrollId: z.string().min(10).max(200),
  code: z.string().trim().min(4).max(12),
});

export const EmailVerifyConfirmSchema = z.object({
  verifyId: z.string().min(10).max(200),
  code: z.string().trim().min(4).max(12),
});

export const PhoneVerifyStartSchema = z.object({
  phoneE164: z.string().trim().min(8).max(20),
});

export const PhoneVerifyConfirmSchema = z.object({
  verifyId: z.string().min(10).max(200),
  code: z.string().trim().min(4).max(12),
});
