export type PromoCodeStatus = "ACTIVE" | "VOIDED" | "EXPIRED";

export type PromoCode = {
  id: string;
  code: string;              // stored uppercase
  currency: "XOF";
  amountMinor: string;       // bigint string
  status: PromoCodeStatus;

  startsAt: string | null;   // ISO
  expiresAt: string | null;  // ISO

  maxTotalUses: number | null;
  maxUsesPerUser: number | null;

  minOrderTotalMinor: string | null;
  requiresFirstOrder: boolean;

  eligibleUserIds: string[] | null;
  conditionsJson: any;

  voidReason: string | null;

  createdAt: string;
  updatedAt: string;
};

export type PromoRedeemInput = {
  idem: string;
  customerId: string;
  code: string;
  orderId?: string | null;
  orderTotalMinor?: string | null;
  isFirstOrder?: boolean | null; // computed by Orders adapter
};

export type PromoRedeemResult = {
  txnId: string;
  promoCodeId: string;
};
