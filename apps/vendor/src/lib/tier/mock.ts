import type { VendorMe } from "./types";

export const mockMeStandard: VendorMe = {
  vendorId: "v_1001",
  name: "Kouma Electronics",
  tier: "standard",
  rating: 4.3,
  orders30d: 112,
  revenue30dXof: 8420000,
  kycReady: true,
  features: {
    bulkUpload: false,
    apiAccess: false,
    promoEligible: false,
    adsTools: false,
    advancedAnalytics: false,
    fastPayout: false,
  },
};

export const mockMePremium: VendorMe = {
  vendorId: "v_1002",
  name: "Zanira Fashion Hub",
  tier: "premium",
  rating: 4.8,
  orders30d: 980,
  revenue30dXof: 64200000,
  kycReady: true,
  features: {
    bulkUpload: true,
    apiAccess: true,
    promoEligible: true,
    adsTools: true,
    advancedAnalytics: true,
    fastPayout: true,
  },
};
