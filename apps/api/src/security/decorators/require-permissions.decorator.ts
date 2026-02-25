import { SetMetadata } from "@nestjs/common";
import type { PermissionCode } from "../rbac/permissions";

export const REQ_PERMS_KEY = "reqPerms";
export const RequirePermissions = (...perms: PermissionCode[]) => SetMetadata(REQ_PERMS_KEY, perms);
