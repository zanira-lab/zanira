export type ReferralPolicy = {
  rewardsEnabled: boolean;
  referralEnabled: boolean;

  // Condition mode chosen by admin
  mode: "SIGNUP" | "FIRST_DELIVERED_NO_RETURN";

  // Delay (hours) after signup before grant in SIGNUP mode (anti-abuse)
  signupDelayHours: number;

  // Return window days (used for FIRST_DELIVERED_NO_RETURN)
  returnWindowDays: number;

  // Minimum order total (minor units) required in FIRST_DELIVERED_NO_RETURN
  minOrderTotalMinor: number;

  // Reward amount for referrer + referred (minor units).
  referrerRewardMinor: number;
  referredRewardMinor: number;

  // Safety limits
  maxRewardsPerReferrerPerDay: number;
};

export type PendingReferralRewardStatus = "PENDING" | "PROCESSING" | "GRANTED" | "VOIDED";

export type PendingReferralRewardRow = {
  id: string;
  referrerId: string;
  referredId: string;
  currency: "XOF";
  status: PendingReferralRewardStatus;
  dueAt: string;
  amountReferrerMinor: string;
  amountReferredMinor: string;
  orderId: string | null;
  voidReason: string | null;
  resultTxnReferrerId: string | null;
  resultTxnReferredId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ReferralLinkRow = {
  id: string;
  referrerId: string;
  referredId: string;
  createdAt: string;
};

export type ReferralQualificationSnapshot = {
  referredId: string;
  qualified: boolean;
  orderId?: string | null;
  deliveredAt?: string | null;
  orderTotalMinor?: string | null;
  invalidated?: boolean;
  returnWindowClosesAt?: string | null;
};
