import type { Request } from "express";

export type UserType = "admin" | "vendor" | "customer";

export type AuthContext = {
  sid: string;
  userId: string;
  userType: UserType;
  tokenVersion: number;
  stepUpUntil?: number; // epoch ms
};

export type AuthedRequest = Request & {
  auth?: AuthContext;
  id?: string; // request id
};