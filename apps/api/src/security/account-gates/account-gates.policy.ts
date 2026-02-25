// apps/api/src/security/account-gates/account-gates.policy.ts

export type GateName =
  | "WALLET_USE"
  | "BNPL_USE"
  | "CUSTOMER_BENEFITS"
  | "VENDOR_PORTAL"
  | "VENDOR_PAYOUTS";

export type UserType = "admin" | "vendor" | "customer";

export type GateRequirements = {
  requireAuth: true;
  allowedUserTypes: UserType[];
  emailVerified?: boolean;
  phoneVerified?: boolean;
  mfaEnabled?: boolean;

  // vendor-only gate
  vendorKycApproved?: boolean;

  // optionally enforce user.status = 'active'
  requireActiveStatus?: boolean;
};

export const GATE_POLICY: Record<GateName, GateRequirements> = {
  // Customers can login without verification, but wallet requires both:
  WALLET_USE: {
    requireAuth: true,
    allowedUserTypes: ["customer", "vendor"],

    // customer wallet: require verified email+phone
    emailVerified: true,
    phoneVerified: true,

    // vendor wallet usage depends on your business rules; keep same requirements
    // (and vendor must be approved anyway)
    vendorKycApproved: true,
    mfaEnabled: true,
    requireActiveStatus: true,
  },

  BNPL_USE: {
    requireAuth: true,
    allowedUserTypes: ["customer"],
    emailVerified: true,
    phoneVerified: true,
    requireActiveStatus: true,
  },

  CUSTOMER_BENEFITS: {
    requireAuth: true,
    allowedUserTypes: ["customer"],
    emailVerified: true,
    phoneVerified: true,
    requireActiveStatus: true,
  },

  VENDOR_PORTAL: {
    requireAuth: true,
    allowedUserTypes: ["vendor"],
    emailVerified: true,
    phoneVerified: true,
    mfaEnabled: true,
    vendorKycApproved: true,
    requireActiveStatus: true,
  },

  VENDOR_PAYOUTS: {
    requireAuth: true,
    allowedUserTypes: ["vendor"],
    emailVerified: true,
    phoneVerified: true,
    mfaEnabled: true,
    vendorKycApproved: true,
    requireActiveStatus: true,
  },
};
