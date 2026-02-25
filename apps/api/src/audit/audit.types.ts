export type AuditActorType = "admin" | "vendor" | "customer" | "system";
export type AuditSeverity = "low" | "medium" | "high" | "critical";
export type AuditCategory =
  | "auth"
  | "iam"
  | "security"
  | "vendor_kyc"
  | "wallet"
  | "ledger"
  | "bnpl"
  | "ops"
  | "system";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export type JsonObject = { [k: string]: JsonValue };

/**
 * Stored event (read model)
 * - meta must already be scrubbed/redacted before persistence
 * - hash/prevHash provide tamper-evident chaining (DB must still be append-only)
 */
export type AuditEvent = {
  id: string;
  createdAt: string; // ISO 8601

  // Who did it
  actorId: string | null;
  actorType: AuditActorType;

  // What happened
  action: string; // e.g. "auth.login.success"
  category: AuditCategory;
  severity: AuditSeverity;
  success: boolean;

  // What it affected
  targetType: string | null;
  targetId: string | null;

  // Request context
  requestId: string | null;
  sessionId: string | null;
  ip: string | null;
  ua: string | null;

  // Tamper-evident chain
  prevHash: string | null;
  hash: string;

  // scrubbed JSON only
  meta: JsonObject | null;
};

export type AuditWrite = {
  actorId: string | null;
  actorType: AuditActorType;

  action: string;
  category?: AuditCategory;          // default in service
  severity?: AuditSeverity;          // default in service
  success?: boolean;                // default true unless error path

  targetType?: string | null;
  targetId?: string | null;

  requestId?: string | null;
  sessionId?: string | null;
  ip?: string | null;
  ua?: string | null;

  // accept unknown; scrubber converts to JsonObject|null
  meta?: unknown;
};

export type AuditSearchQuery = {
  limit: number;               // validate <= 200
  cursor?: string | null;      // created_at cursor (ISO or opaque)
  actorId?: string | null;
  actorType?: AuditActorType | null;

  category?: AuditCategory | null;
  severity?: AuditSeverity | null;
  success?: boolean | null;

  action?: string | null;       // exact match
  actionPrefix?: string | null; // "auth.", "wallet.", etc

  targetType?: string | null;
  targetId?: string | null;

  // text search over meta (ILIKE) — must be length-limited at runtime
  q?: string | null;
};
