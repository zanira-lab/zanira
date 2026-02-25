export type VendorStatus =
  | "pending"
  | "active"
  | "rejected"
  | "suspended"
  | "frozen"
  | "archived"
  | "deleted";

export type VendorActorType = "admin" | "vendor" | "system";

export type StatusChangeInput = {
  vendorId: string;
  toStatus: VendorStatus;
  reasonCode?: string | null;
  reason?: string | null;
  actorType: VendorActorType;
  actorId?: string | null;
};