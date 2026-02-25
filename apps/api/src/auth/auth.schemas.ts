import { z } from "zod";

export const UserTypeSchema = z.enum(["admin", "vendor", "customer"]);
export type UserType = z.infer<typeof UserTypeSchema>;

export const EmailSchema = z.string().trim().toLowerCase().email().max(254);
export const PasswordSchema = z.string().min(12).max(200);

export const LoginSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
});

export const VerifyEmailSchema = z.object({
  email: EmailSchema,
  code: z.string().min(4).max(12),
});

export const VerifyPhoneSchema = z.object({
  phoneE164: z.string().min(8).max(20),
  code: z.string().min(4).max(12),
});

export const CustomerSignupSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  phoneE164: z.string().min(8).max(20).optional(),
});

export const VendorSignupSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,

  phoneE164: z.string().min(8).max(20),

  // KYC fields (must match the ID card after review)
  idCardNumber: z.string().min(5).max(64),
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // YYYY-MM-DD
});
