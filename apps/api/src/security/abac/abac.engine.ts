import type { AbacDecision, AbacContext, Principal } from "./abac.types";
import { AbacPolicies } from "./abac.policies";

export class AbacEngine {
  evaluate(args: {
    policy: string;
    principal: Principal | null;
    resource: any | null; // loaded server-side, never from client
    ctx: AbacContext;
  }): AbacDecision {
    const { policy, principal, resource, ctx } = args;

    if (!principal) return { allow: false, reason: "ABAC_PRINCIPAL_MISSING" };

    const fn = AbacPolicies[policy];
    if (!fn) return { allow: false, reason: "ABAC_POLICY_NOT_FOUND" };

    // Enforce Step-Up for high sensitivity actions at ABAC layer
    if (ctx.sensitivity === "high" && !principal.stepUpOk) {
      return { allow: false, reason: "STEP_UP_REQUIRED" };
    }

    // All decisions come from policy function
    return fn({ principal, resource, ctx });
  }
}
