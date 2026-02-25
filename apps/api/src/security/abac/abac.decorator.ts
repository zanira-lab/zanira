import { SetMetadata } from "@nestjs/common";
import { ABAC_META } from "./abac.constants";
import type { AbacAction, AbacSensitivity } from "./abac.types";

export type AbacRuleMeta = {
  policy: string;
  action: AbacAction;
  resource: string;
  sensitivity?: AbacSensitivity;
};

export function Abac(meta: AbacRuleMeta) {
  return SetMetadata(ABAC_META.rule, {
    ...meta,
    sensitivity: meta.sensitivity ?? "normal",
  } satisfies AbacRuleMeta);
}
