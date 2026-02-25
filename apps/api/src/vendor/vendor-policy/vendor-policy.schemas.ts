import { z } from "zod";
import { POLICY_KEYS } from "./vendor-policy.keys";

export const PolicyKeySchema = z.enum(Object.values(POLICY_KEYS) as [string, ...string[]]);

export const AdminPolicySetSchema = z.object({
  key: PolicyKeySchema,
  value: z.any(),
}).strict();

export const AdminPolicyListSchema = z.object({
  prefix: z.string().trim().max(64).optional(),
}).strict();