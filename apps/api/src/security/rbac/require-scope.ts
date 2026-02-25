// apps/api/src/security/rbac/require-scope.ts
import { SetMetadata } from "@nestjs/common";

export const REQ_SCOPES = "req_scopes";
export const RequireScope = (...scopes: string[]) => SetMetadata(REQ_SCOPES, scopes);