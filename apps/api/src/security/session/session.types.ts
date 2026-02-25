// apps/api/src/security/session/session.types.ts
import type { UserType } from "../http/authed-request";

export type SessionRecord = {
  sid: string;
  userId: string;
  userType: UserType;
  tokenVersion: number;

  createdAt: number; // epoch ms
  lastSeenAt: number; // epoch ms

  // device binding (hashed)
  ipHash: string;
  uaHash: string;

  // optional step-up window (epoch ms)
  stepUpUntil?: number | null;
};
