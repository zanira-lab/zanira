export type VendorTier = "standard" | "premium";

export type KycStatus = "pending" | "approved" | "rejected" | "needs_more_info";

export type VendorStatus = "active" | "suspended" | "pending_kyc" | "frozen";

export type Vendor = {
  id: string;
  name: string;
  email: string;
  tier: VendorTier;
  status: VendorStatus;
  kycStatus: KycStatus;

  departmentId?: string | null; // for ABAC scope
  joinedAt: string; // ISO
  lastSeenAt: string; // ISO

  rating: number; // 0-5
  orders30d: number;
  revenue30dXof: number;
  refundRate30d: number; // 0..1
  disputeRate30d: number; // 0..1
  riskScore: number; // 0..100

  payoutDelayDays: number;
  reserveHoldPct: number; // 0..1
};

export type TierChangeRequest = {
  id: string;
  vendorId: string;
  vendorName: string;
  currentTier: VendorTier;
  requestedTier: VendorTier;
  createdAt: string;
  type: "vendor_request" | "auto_eligible";
  eligibilityScore: number; // 0..100
  notes?: string | null;
  riskFlags: string[];
  kycReady: boolean;
};

export type TierRules = {
  version: number;
  updatedAt: string;
  updatedBy: string;

  standard: {
    commissionPct: number; // e.g. 0.15
    payoutDelayDays: number;
    reserveHoldPct: number;
    maxListings: number;
    maxOrdersPerDay: number;
    features: TierFeatures;
  };

  premium: {
    commissionPct: number; // e.g. 0.08
    payoutDelayDays: number;
    reserveHoldPct: number;
    maxListings: number; // can be huge
    maxOrdersPerDay: number; // can be huge
    features: TierFeatures;
  };
};

export type TierFeatures = {
  bulkUpload: boolean;
  apiAccess: boolean;
  promoEligible: boolean;
  adsTools: boolean;
  advancedAnalytics: boolean;
  fastPayout: boolean;
};

export type TierChangeAuditRow = {
  id: string;
  at: string; // ISO
  vendorId: string;
  vendorName: string;
  actorId: string;
  actorName: string;

  fromTier: VendorTier;
  toTier: VendorTier;

  reason: string;
  effectiveAt: string; // ISO
  requestId: string;
  ip: string;
  ua: string;
};
