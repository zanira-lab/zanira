export type VendorTier = "standard" | "premium";

export type VendorMe = {
  vendorId: string;
  name: string;
  tier: VendorTier;
  rating: number;
  orders30d: number;
  revenue30dXof: number;
  kycReady: boolean;

  features: {
    bulkUpload: boolean;
    apiAccess: boolean;
    promoEligible: boolean;
    adsTools: boolean;
    advancedAnalytics: boolean;
    fastPayout: boolean;
  };
};
