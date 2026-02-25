import { ForbiddenException } from "@nestjs/common";

/**
 * Canonical ABAC Principal (trusted identity snapshot)
 * Built ONLY from authenticated session/JWT payload.
 * Never from request body/query.
 */
export type AbacPrincipal = {
  userId: string;
  userType: "admin" | "subadmin" | "vendor" | "customer";
  roles: string[];

  // Scope attributes
  departmentIds: string[];
  vendorId?: string;

  // Security state flags
  emailVerified: boolean;
  phoneVerified: boolean;
  kycApproved: boolean;

  mfaOk: boolean;
  stepUpOk: boolean;

  tokenVersion: number;
};

/**
 * Runtime validator + normalizer.
 * Fail-closed (throws) on any malformed or missing critical field.
 */
export function buildAbacPrincipal(user: any): AbacPrincipal {
  if (!user || typeof user !== "object") {
    throw new ForbiddenException("PRINCIPAL_MISSING");
  }

  const userId = String(user.userId ?? "");
  const userType = String(user.userType ?? "");
  const roles = Array.isArray(user.roles) ? user.roles.map(String) : [];

  if (!userId) throw new ForbiddenException("PRINCIPAL_USERID_MISSING");

  if (!["admin", "subadmin", "vendor", "customer"].includes(userType)) {
    throw new ForbiddenException("PRINCIPAL_USERTYPE_INVALID");
  }

  // Department scope — force array of strings
  const departmentIdsRaw = Array.isArray(user.departmentIds)
    ? user.departmentIds
    : user.departmentId
      ? [user.departmentId]
      : [];

  const departmentIds = departmentIdsRaw.map((x: any) => String(x));

  const principal: AbacPrincipal = {
    userId,
    userType: userType as AbacPrincipal["userType"],
    roles,

    departmentIds,
    vendorId: user.vendorId ? String(user.vendorId) : undefined,

    emailVerified: Boolean(user.emailVerified),
    phoneVerified: Boolean(user.phoneVerified),
    kycApproved: Boolean(user.kycApproved),

    mfaOk: Boolean(user.mfaOk),
    stepUpOk: Boolean(user.stepUpOk),

    tokenVersion: Number(user.tokenVersion ?? 0),
  };

  // Freeze to prevent mutation by downstream code
  return Object.freeze(principal);
}
