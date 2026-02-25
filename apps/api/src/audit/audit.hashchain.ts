import crypto from "crypto";
import type { AuditWrite } from "./audit.types";
import { redactAuditMeta } from "./audit.scrub";

export function sha256Hex(s: string) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

/** Canonical JSON stringify: sorts object keys recursively */
function canonicalize(value: any): any {
  if (value == null) return null;

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;

  if (Array.isArray(value)) return value.map(canonicalize);

  if (typeof value === "object") {
    const out: Record<string, any> = {};
    const keys = Object.keys(value).sort();
    for (const k of keys) out[k] = canonicalize(value[k]);
    return out;
  }

  return String(value);
}

function canonicalJSONStringify(value: any) {
  return JSON.stringify(canonicalize(value));
}

/**
 * Deterministic payload builder:
 * - canonical JSON (sorted keys)
 * - includes previous hash
 * - meta is scrubbed before hashing
 */
export function buildAuditChainHash(prevHash: string | null, rec: AuditWrite, createdAtIso: string) {
  const metaScrubbed = redactAuditMeta(rec.meta ?? null);

  const payload = {
    v: 1, // version for forward compatibility
    prevHash: prevHash ?? null,
    createdAt: createdAtIso,

    actorId: rec.actorId ?? null,
    actorType: rec.actorType,
    action: rec.action,

    targetType: rec.targetType ?? null,
    targetId: rec.targetId ?? null,

    ip: rec.ip ?? null,
    ua: rec.ua ?? null,

    meta: metaScrubbed ?? null,
  };

  const body = "ZANIRA_AUDIT_V1|" + canonicalJSONStringify(payload);
  return sha256Hex(body);
}
