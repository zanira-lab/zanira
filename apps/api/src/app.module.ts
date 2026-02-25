// apps/api/src/app.module.ts
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { z } from "zod";
import path from "path";

import { SecurityModule } from "./security/security.module";
import { DbModule } from "./db/db.module";

import { LedgerModule } from "./ledger/ledger.module";
import { WalletModule } from "./wallet/wallet.module";
import { HealthModule } from "./health/health.module";
//import { AuthModule } from "./auth/auth.module";

import { VendorKycAdminModule } from "./admin/vendor-kyc/vendor-kyc.admin.module";
import { VendorKycModule } from "./vendor-kyc/vendor-kyc.module";
import { AdminProvisionModule } from "./admin/admin-provision/admin-provision.module";
import { AdminInviteModule } from "./auth/admin-invite/admin-invite.module";
import { AdminAuditModule } from "./audit/admin-audit.module";
import { BnplModule } from "./bnpl/bnpl.module";
import { BnplAdminModule } from "./admin/bnpl/bnpl.admin.module";
import { BnplVendorModule } from "./vendor/bnpl/bnpl.vendor.module";
import { BnplCustomerModule } from "./customer/bnpl/bnpl.customer.module";
import { VendorOpsModule } from "./vendorops/vendorops.module";


import { VendorPolicyModule } from "./vendor/vendor-policy/vendor-policy.module";
import { VendorRiskModule } from "./vendor/vendor-risk/vendor-risk.module";
import { VendorAppealsModule } from "./vendor/vendor-appeals/vendor-appeals.module";
import { VendorAdminModule } from "./vendor/vendor-admin/vendor-admin.module";
import { VendorDashboardModule } from "./vendor/vendor-dashboard/vendor-dashboard.module";
import { VendorPayoutModule } from "./vendor/vendor-payout/vendor-payout.module";





/**
 * 🔐 Strict env validation (fail fast)
 * Security-critical config MUST exist or app will not boot.
 */
const EnvSchema = z.object({
  NODE_ENV: z.string().default("development"),

  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().default(4000),
  GLOBAL_PREFIX: z.string().default("api"),

  // ─────────────────────────────
  // Databases (required)
  // ─────────────────────────────
  DATABASE_URL_IAM: z.string().min(10),
  DATABASE_URL_COMMERCE: z.string().min(10),
  DATABASE_URL_LEDGER: z.string().min(10),
  DATABASE_URL_VENDOROPS: z.string().min(10),

  // ─────────────────────────────
  // Redis (required)
  // ─────────────────────────────
  REDIS_URL: z.string().min(5),

  // ─────────────────────────────
  // Cookies / Session Security
  // ─────────────────────────────
  COOKIE_NAME: z.string().default("zanira.sid"),
  REFRESH_COOKIE_NAME: z.string().default("zanira.rid"),
  COOKIE_SECURE: z.string().default("true"),
  COOKIE_SAMESITE: z.enum(["lax", "strict", "none"]).default("lax"),

  SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(86400),

  // ─────────────────────────────
  // CSRF Protection
  // ─────────────────────────────
  CSRF_SECRET: z.string().min(16),
  CSRF_COOKIE_NAME: z.string().default("zanira.csrf"),
  CSRF_HEADER_NAME: z.string().default("x-csrf-token"),

  // ─────────────────────────────
  // 🔐 KMS / Secret Encryption (REQUIRED)
  // ─────────────────────────────
  KMS_PROVIDER: z.enum(["local", "aws", "gcp"]).default("local"),

  // base64(32 bytes) → usually 44 chars
  KMS_LOCAL_MASTER_KEY_B64: z.string().min(40),
});

type Env = z.infer<typeof EnvSchema>;

function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = EnvSchema.safeParse(raw);

  if (!parsed.success) {
    console.error("\n❌ ENV VALIDATION ERROR\n");
    console.error(parsed.error.format());
    throw new Error("Invalid environment configuration");
  }

  return parsed.data;
}

@Module({
  imports: [
    /**
     * ⚙️ Global config — validated + monorepo-safe env loading
     */
    ConfigModule.forRoot({
      isGlobal: true,

      // Explicit paths → fixes monorepo + pnpm workspace cwd issues
      envFilePath: [
        path.resolve(process.cwd(), "apps/api/.env.local"),
        path.resolve(process.cwd(), "apps/api/.env"),
        ".env",
      ],

      validate: validateEnv,
      expandVariables: true,
    }),

    /**
     * 🔐 Security FIRST
     * Registers global guards, filters, session, csrf, rate limit, etc.
     */
    SecurityModule,
    BnplCustomerModule,
    VendorOpsModule,
    VendorDashboardModule,
    VendorPayoutModule,

    /**
     * 🗄️ Database pools
     */
    DbModule,

    /**
     * 💰 Core domain modules
     */
    LedgerModule,
    WalletModule,
    HealthModule,

    BnplModule,
     BnplAdminModule,
     BnplVendorModule,
     VendorPolicyModule,
     VendorRiskModule,
     VendorAppealsModule,
     VendorAdminModule,

    

    /**
     * 🔑 Auth + IAM
     */
    //AuthModule,
    AdminInviteModule,
    AdminProvisionModule,
     AdminAuditModule,

    /**
     * 🧾 Vendor KYC
     */
    VendorKycAdminModule,
    VendorKycModule,
  ],
})
export class AppModule {}
