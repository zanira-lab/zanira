// apps/api/src/security/account-gates/account-gates.decorator.ts
import { SetMetadata } from "@nestjs/common";
import type { GateName } from "./account-gates.policy";

export const SEC_ACCOUNT_GATE = "SEC_ACCOUNT_GATE";
export const AccountGate = (gate: GateName) => SetMetadata(SEC_ACCOUNT_GATE, gate);
