export type PayoutMode = "auto" | "manual";
export type GlobalMode = "auto" | "manual" | "paused";
export type Cadence = "weekly" | "monthly";

export type MethodType = "mobile_money" | "bank" | "paypal" | "card";
export type MethodStatus = "active" | "disabled" | "needs_reverify";

export type Provider = "stub" | "stripe" | "paypal" | "flutterwave" | "manual";