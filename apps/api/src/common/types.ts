export type UserType = "admin" | "vendor" | "customer";

export type AuthedContext = {
  sid: string;
  userId: string;
  userType: UserType;
  tokenVersion: number;
  stepUpUntil?: number;
};
