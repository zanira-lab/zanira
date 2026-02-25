import type { AbacDecision, AbacContext, Principal, AbacScope } from "./abac.types";

type PolicyArgs = {
  principal: Principal;
  resource: any | null;
  ctx: AbacContext;
};

function allow(scope?: AbacScope): AbacDecision {
  return { allow: true, scope };
}
function deny(reason: string): AbacDecision {
  return { allow: false, reason };
}

function isAdmin(p: Principal) {
  return p.userType === "admin" || p.roles.includes("admin");
}

function isSubadmin(p: Principal) {
  return p.userType === "subadmin";
}

/**
 * HARD RULE:
 * Subadmin can ONLY access resources within their departmentIds.
 * If departmentIds missing => deny.
 */
function subadminDepartmentScope(p: Principal): AbacDecision {
  const deptIds = p.departmentIds ?? [];
  if (!Array.isArray(deptIds) || deptIds.length === 0) {
    return deny("SUBADMIN_DEPARTMENT_SCOPE_MISSING");
  }
  return allow({ departmentIds: deptIds });
}

/**
 * Resource-based department check (server-loaded resource must contain departmentId)
 */
function checkResourceDepartment(p: Principal, resource: any): AbacDecision {
  if (!resource) return deny("ABAC_RESOURCE_REQUIRED");
  const dept = resource.departmentId;
  if (!dept) return deny("RESOURCE_DEPARTMENT_MISSING");

  const deptId = String(dept);
  const allowed = Array.isArray(p.departmentIds) ? p.departmentIds : [];
  if (!allowed.includes(deptId)) return deny("DEPARTMENT_SCOPE_VIOLATION");

  return allow();
}

export const AbacPolicies: Record<string, (args: PolicyArgs) => AbacDecision> = {
  "dashboard.department.view": ({ principal, resource }) => {
    if (isAdmin(principal)) return allow();
    if (isSubadmin(principal)) return checkResourceDepartment(principal, resource);
    return deny("NOT_ALLOWED");
  },

  "audit.list": ({ principal }) => {
    if (isAdmin(principal)) return allow();
    if (isSubadmin(principal)) return subadminDepartmentScope(principal);
    return deny("NOT_ALLOWED");
  },

  "audit.export": ({ principal }) => {
    if (isAdmin(principal)) return allow();
    if (isSubadmin(principal)) return subadminDepartmentScope(principal);
    return deny("NOT_ALLOWED");
  },

  "vendorKyc.admin.list": ({ principal }) => {
    if (isAdmin(principal)) return allow();
    if (isSubadmin(principal)) return subadminDepartmentScope(principal);
    return deny("NOT_ALLOWED");
  },

  "vendorKyc.admin.read": ({ principal, resource }) => {
    if (isAdmin(principal)) return allow();
    if (isSubadmin(principal)) return checkResourceDepartment(principal, resource);
    return deny("NOT_ALLOWED");
  },
};
