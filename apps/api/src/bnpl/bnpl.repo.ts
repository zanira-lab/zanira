// apps/api/src/bnpl/bnpl.repo.ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Inject } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { DB_BNPL } from "../db/db.tokens";
import type { BnplPlan } from "./bnpl.types";

// ============================================================
// Types
// ============================================================

export type BnplLoanItemRow = {
  id: string;
  loanId: string;
  orderId: string;
  vendorId: string;
  productId: string;
  sku: string | null;
  qty: number;
  lineTotalCents: number;
  createdAt: string;
};

export type AuditCtx = {
  actorType?: string; // admin|customer|vendor|system
  actorId?: string;
  requestId?: string;
  ip?: string;
  ua?: string;
};

export type LoanStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "active"
  | "paused"
  | "completed"
  | "defaulted"
  | "written_off"
  | "cancelled";

export type BnplLoanRow = {
  id: string;
  customerId: string;
  vendorId: string | null;
  orderId: string;
  currency: string;
  principalCents: number;
  status: LoanStatus;
  planId: string;
  snapshotJson: any;
  createdAt: string;
};

export type BnplInstallmentRow = {
  id: string;
  loanId: string;
  installmentNo: number;
  dueDate: string; // YYYY-MM-DD
  status: string;
  amountCents: number;
  principalCents: number;
  feeCents: number;
  interestCents: number;
  lateFeeCents: number;
  paidCents: number;
  paidAt: string | null;
};

export type BnplPaymentRow = {
  id: string;
  loanId: string;
  customerId: string;
  currency: string;
  amountCents: number;
  provider: string;
  providerEventId: string;
  providerRef: string | null;
  status: string;
  createdAt: string;
};

// ---- Settlement types ----
export type BnplPaymentForSettlement = {
  id: string;
  loanId: string;
  customerId: string;
  currency: string;
  amountCents: number;
  provider: string;
  providerEventId: string;
  status: string;
  isAllocated: boolean;
  createdAt: string;
};

type InstallmentForUpdate = {
  id: string;
  loanId: string;
  installmentNo: number;
  dueDate: string;
  status: string;

  amountCents: number;
  principalCents: number;
  feeCents: number;
  interestCents: number;
  lateFeeCents: number;

  paidCents: number;
  paidAt: string | null;
};

// ---- Event/outbox row type (matches your bnpl.event columns) ----
export type BnplOutboxRow = {
  id: string;
  type: string;

  loan_id: string | null;
  payment_id: string | null;
  provider_event_id: string | null;

  payload_json: any;

  created_at: string;
  processed_at: string | null;

  status: "pending" | "processing" | "done" | "failed";
  available_at: string;
  attempts: number;

  locked_until: string | null;
  locked_by: string | null;

  last_error: string | null;
  handler: string | null;

  external_key: string | null;
  result_meta: any | null;

  customer_id: string | null;
  provider: string | null;
  provider_ref: string | null;
  meta_json: any | null;
};

// “Nice” shape used by jobs/services (camelCase + minimal fields)
export type BnplOutboxEventRow = {
  id: string;
  type: string;

  loanId: string | null;
  paymentId: string | null;
  customerId: string | null;

  providerEventId: string | null;
  provider: string | null;
  providerRef: string | null;

  payloadJson: any;
  metaJson: any | null;

  createdAt: string;
  processedAt: string | null;

  status: "pending" | "processing" | "done" | "failed";
  availableAt: string;
  attempts: number;

  lockedUntil: string | null;
  lockedBy: string | null;

  lastError: string | null;
  handler: string | null;

  externalKey: string | null;
  resultMeta: any | null;
};

// ===== Customer-facing row types =====
export type CustomerLoanListRow = {
  id: string;
  orderId: string;
  vendorId: string | null;
  currency: string;
  principalCents: number;
  status: string;
  createdAt: string;
  autopayEnabled: boolean;
};

export type CustomerPaymentRow = {
  id: string;
  loanId: string;
  customerId: string;
  currency: string;
  amountCents: number;
  provider: string;
  providerEventId: string;
  providerRef: string | null;
  status: string;
  createdAt: string;
};

export type CustomerInstallmentPickRow = {
  id: string;
  loanId: string;
  installmentNo: number;
  dueDate: string; // YYYY-MM-DD
  status: string;
  amountCents: number;
  paidCents: number;
};

// ✅ NEW: receipts + statements (customer UI)
export type CustomerReceipt = {
  payment: CustomerPaymentRow;
  allocationTotals: {
    amountCents: number;
    principalCents: number;
    vendorEarnedCents: number;
    platformFeeCents: number;
    heldVendorEarnedCents: number;
  };
};

export type CustomerStatement = {
  month: string; // YYYY-MM
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD (exclusive)
  payments: Array<{
    id: string;
    loanId: string;
    currency: string;
    amountCents: number;
    provider: string;
    providerEventId: string;
    providerRef: string | null;
    status: string;
    createdAt: string;
  }>;
  totals: {
    amountCents: number;
    principalCents: number;
    platformFeeCents: number;
    vendorEarnedCents: number;
    heldVendorEarnedCents: number;
  };
};

// ============================================================
// ✅ Vendor types
// ============================================================

export type VendorLoanListQuery = {
  limit: number;
  offset: number;
  status?: string;
  orderId?: string;
  customerId?: string;
};

export type VendorLoanListRow = {
  loanId: string;
  orderId: string;
  customerId: string;
  vendorId: string;
  currency: string;
  principalCents: number;
  status: string;
  autopayEnabled: boolean;
  createdAt: string;

  totalDueCents: number;
  totalPaidCents: number;
  nextDueDate: string | null;
  nextDueAmountCents: number | null;
  isOverdue: boolean;
};

export type VendorLoanDetail = {
  loan: BnplLoanRow;
  installments: BnplInstallmentRow[];
  paymentTotals: { totalCapturedCents: number; totalAllocatedCents: number };
};

export type VendorSettlementSummary = {
  currency: string;
  from: string;
  to: string;
  amountCents: number;
  principalCents: number;
  vendorEarnedCents: number;
  platformFeeCents: number;
  heldVendorEarnedCents: number;
  allocationsCount: number;
  distinctOrders: number;
  distinctCustomers: number;
};

export type VendorSettlementEntry = {
  id: string;
  createdAt: string;

  orderId: string;
  loanId: string;
  paymentId: string;
  installmentId: string | null;

  currency: string;
  kind: string;

  amountCents: number;
  principalCents: number;
  vendorEarnedCents: number;
  platformFeeCents: number;

  isHeld: boolean;
  holdReason: string | null;
};

export type VendorBenefitsSummaryRow = {
  day: string; // YYYY-MM-DD
  amountCents: number;
  vendorEarnedCents: number;
  heldVendorEarnedCents: number;
  allocationsCount: number;
  distinctCustomers: number;
  distinctOrders: number;
};

export type VendorBenefitsByProductRow = {
  productId: string;
  amountCents: number;
  vendorEarnedCents: number;
  heldVendorEarnedCents: number;
  allocationsCount: number;
  distinctCustomers: number;
};

export type VendorBenefitsByCustomerRow = {
  customerId: string;
  amountCents: number;
  vendorEarnedCents: number;
  heldVendorEarnedCents: number;
  allocationsCount: number;
  distinctOrders: number;
};

export type VendorDisputeRow = {
  id: string;
  vendorId: string;
  orderId: string;
  loanId: string | null;
  customerId: string | null;
  reason: string;
  details: string | null;
  status: string;
  holdSettlement: boolean;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
};

// ============================================================
// ✅ Admin ops + queues + recon types (merged/unified)
// ============================================================

export type AdminLoanListRow = {
  id: string;
  customerId: string;
  vendorId: string | null;
  orderId: string;
  currency: string;
  principalCents: number;
  status: string;
  autopayEnabled: boolean;
  createdAt: string;
  updatedAt: string;

  // rollups (present in adminListLoansFiltered)
  totalDueCents: number;
  totalPaidCents: number;
  nextDueDate: string | null;
  isOverdue: boolean;
};

export type AdminLoanFull = {
  loan: BnplLoanRow;
  installments: BnplInstallmentRow[];
  payments: CustomerPaymentRow[];
  events: Array<{
    id: string;
    type: string;
    status: string;
    handler: string | null;
    attempts: number;
    availableAt: string;
    createdAt: string;
    processedAt: string | null;
    provider: string | null;
    providerEventId: string | null;
    externalKey: string | null;
    lastError: string | null;
  }>;
};

export type AdminOutboxListRow = {
  id: string;
  type: string;
  status: string;
  handler: string | null;
  attempts: number;
  availableAt: string;
  createdAt: string;
  processedAt: string | null;
  lockedUntil: string | null;
  lockedBy: string | null;
  provider: string | null;
  providerEventId: string | null;
  externalKey: string | null;
  lastError: string | null;
};

export type AdminLoanDetailRow = {
  loan: BnplLoanRow;
  installments: BnplInstallmentRow[];
  payments: CustomerPaymentRow[];
  totals: {
    totalCapturedCents: number;
    totalAllocatedCents: number;
  };
};

export type AdminOverdueRow = {
  installmentId: string;
  loanId: string;
  orderId: string;
  customerId: string;
  vendorId: string | null;
  currency: string;
  dueDate: string;
  amountCents: number;
  paidCents: number;
  status: string;
};

// ============================================================
// Helpers
// ============================================================

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}
function safeNullableStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}
function upper3(v: unknown) {
  const s = String(v ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) throw new BadRequestException("currency must be 3 letters");
  return s;
}
function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}
function clampInt(n: unknown, min: number, max: number) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}
function toIso(d: Date) {
  return d.toISOString();
}
function safeIsoDate(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return s;
}
function safeText(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

function mapOutboxRow(r: BnplOutboxRow): BnplOutboxEventRow {
  return {
    id: String(r.id),
    type: String(r.type),

    loanId: r.loan_id,
    paymentId: r.payment_id,
    customerId: r.customer_id,

    providerEventId: r.provider_event_id,
    provider: r.provider,
    providerRef: r.provider_ref,

    payloadJson: r.payload_json,
    metaJson: r.meta_json,

    createdAt: String(r.created_at),
    processedAt: r.processed_at ? String(r.processed_at) : null,

    status: r.status,
    availableAt: String(r.available_at),
    attempts: Number(r.attempts ?? 0),

    lockedUntil: r.locked_until ? String(r.locked_until) : null,
    lockedBy: r.locked_by ? String(r.locked_by) : null,

    lastError: r.last_error ? String(r.last_error) : null,
    handler: r.handler ? String(r.handler) : null,

    externalKey: r.external_key ? String(r.external_key) : null,
    resultMeta: r.result_meta ?? null,
  };
}

// ✅ month utility for statements (UTC, exclusive end)
function monthRange(monthYYYYMM: string) {
  const [y, m] = monthYYYYMM.split("-").map((x) => Number(x));
  const from = new Date(Date.UTC(y!, m! - 1, 1));
  const to = new Date(Date.UTC(y!, m!, 1));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { from: iso(from), to: iso(to) };
}

// ============================================================
// Repo
// ============================================================

@Injectable()
export class BnplRepo {
  private readonly log = new Logger("BnplRepo");
  constructor(@Inject(DB_BNPL) private readonly db: Pool) {}

  // ============================================================
  // TX helpers
  // ============================================================

  /** Tx helper that also sets per-tx audit context variables. */
  async withAuditTx<T>(ctx: AuditCtx | undefined, fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");

      await client.query(`select set_config('app.actor_type', $1, true)`, [safeStr(ctx?.actorType, 32)]);
      await client.query(`select set_config('app.actor_id',   $1, true)`, [safeStr(ctx?.actorId, 128)]);
      await client.query(`select set_config('app.request_id', $1, true)`, [safeStr(ctx?.requestId, 128)]);
      await client.query(`select set_config('app.ip',         $1, true)`, [safeStr(ctx?.ip, 64)]);
      await client.query(`select set_config('app.ua',         $1, true)`, [safeStr(ctx?.ua, 256)]);

      const out = await fn(client);

      await client.query("COMMIT");
      return out;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  /** Plain tx helper (used by outbox/locks). */
  private async withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.db.connect();
    try {
      await c.query("BEGIN");
      const out = await fn(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }

  // ============================================================
  // DELINQUENCY ENGINE (batch, set-based)
  // ============================================================

  async delinquencySweep(args: { limit: number; handler?: string }): Promise<{ processed: number }> {
    const limit = Math.max(1, Math.min(args.limit, 500));
    const handler = (args.handler ?? "delinquency").trim() || "delinquency";

    return this.withTx(async (c) => {
      const q = `
        with pick as (
          select i.id
          from bnpl.installment i
          where i.due_date < current_date
            and i.status in ('scheduled','partial')
            and i.paid_cents < i.amount_cents
          order by i.due_date asc, i.id asc
          limit $1
          for update skip locked
        ),
        upd as (
          update bnpl.installment i
          set
            status = 'overdue',
            late_fee_cents =
              least(
                coalesce(nullif((l.snapshot_json->>'lateFeeCapCents')::bigint, 0), 9223372036854775807),
                greatest(
                  coalesce(i.late_fee_cents, 0),
                  coalesce((l.snapshot_json->>'lateFeeCents')::bigint, 0)
                )
              )
          from pick p
          join bnpl.loan l on l.id = i.loan_id
          where i.id = p.id
          returning
            i.id as installment_id,
            i.loan_id,
            l.customer_id,
            l.vendor_id,
            l.order_id,
            l.currency,
            i.due_date,
            i.amount_cents,
            i.paid_cents,
            i.late_fee_cents
        ),
        ins as (
          insert into bnpl.event (
            type,
            loan_id,
            customer_id,
            provider,
            payload_json,
            meta_json,
            status,
            available_at,
            attempts,
            handler,
            external_key
          )
          select
            'installment.overdue',
            u.loan_id,
            u.customer_id,
            'platform',
            jsonb_build_object(
              'installmentId', u.installment_id,
              'loanId', u.loan_id,
              'dueDate', u.due_date::text,
              'amountCents', u.amount_cents,
              'paidCents', u.paid_cents,
              'lateFeeCents', u.late_fee_cents,
              'at', now()
            ),
            jsonb_build_object(
              'source', 'delinquency_sweep',
              'day', current_date::text
            ),
            'pending',
            now(),
            0,
            $2,
            ('inst_overdue:' || u.installment_id::text || ':' || current_date::text)
          from upd u
          on conflict (external_key) do nothing
          returning 1
        )
        select (select count(*)::int from upd) as processed
      `;

      const r = await c.query<{ processed: number }>(q, [limit, handler]);
      return { processed: r.rows[0]?.processed ?? 0 };
    });
  }

  // ============================================================
  // JOB LOCKS
  // ============================================================

  async tryAcquireJobLock(name: string, lockedBy: string, ttlMs: number): Promise<boolean> {
    const lockName = safeStr(name, 80);
    const by = safeStr(lockedBy, 120);
    if (!lockName) throw new BadRequestException("job lock name required");
    if (!by) throw new BadRequestException("lockedBy required");

    const ttlSeconds = clamp(Math.floor(ttlMs / 1000), 3, 3600);

    return this.withTx(async (c) => {
      await c.query(
        `
        insert into bnpl.job_lock (name, locked_until, locked_by, heartbeat_at, created_at, updated_at)
        values ($1, now(), $2, now(), now(), now())
        on conflict (name) do nothing
        `,
        [lockName, by],
      );

      const r = await c.query<{ ok: boolean }>(
        `
        update bnpl.job_lock
        set
          locked_until = now() + make_interval(secs => $2::int),
          locked_by = $3,
          heartbeat_at = now(),
          updated_at = now()
        where name = $1
          and locked_until <= now()
        returning true as ok
        `,
        [lockName, ttlSeconds, by],
      );

      return r.rowCount === 1;
    });
  }

  async releaseJobLock(name: string, lockedBy: string): Promise<void> {
    const lockName = safeStr(name, 80);
    const by = safeStr(lockedBy, 120);
    if (!lockName || !by) return;

    await this.db.query(
      `
      update bnpl.job_lock
      set locked_until = now(), updated_at = now()
      where name = $1 and locked_by = $2
      `,
      [lockName, by],
    );
  }

  // ============================================================
  // Plans
  // ============================================================

  /**
   * Customer/vendor-facing plans list:
   * ✅ filters to currently-effective windows
   * ✅ optional currency filter
   * ✅ optional activeOnly
   */
  async listPlans(args: { currency?: string; activeOnly: boolean; limit: number }): Promise<BnplPlan[]> {
    const limit = clamp(args.limit, 1, 200);
    const currency = args.currency ? upper3(args.currency) : null;

    const q = `
      select
        id,
        code,
        name,
        term_months as "termMonths",
        apr_bps as "aprBps",
        fee_bps as "feeBps",
        late_fee_cents as "lateFeeCents",
        late_fee_cap_cents as "lateFeeCapCents",
        is_active as "isActive",
        currency,
        min_principal_cents as "minPrincipalCents",
        max_principal_cents as "maxPrincipalCents",
        plan_version as "planVersion",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from bnpl.plan
      where
        ($1::char(3) is null or currency = $1::char(3))
        and ($2::boolean = false or is_active = true)
        and (effective_from <= current_date)
        and (effective_to is null or effective_to >= current_date)
      order by is_active desc, term_months asc, code asc
      limit $3
    `;
    const r = await this.db.query<BnplPlan>(q, [currency, !!args.activeOnly, limit]);
    return r.rows;
  }

  async getPlanByCode(code: string): Promise<BnplPlan | null> {
    const c = safeStr(code, 64).toUpperCase();
    if (!c) return null;

    const q = `
      select
        id,
        code,
        name,
        term_months as "termMonths",
        apr_bps as "aprBps",
        fee_bps as "feeBps",
        late_fee_cents as "lateFeeCents",
        late_fee_cap_cents as "lateFeeCapCents",
        is_active as "isActive",
        currency,
        min_principal_cents as "minPrincipalCents",
        max_principal_cents as "maxPrincipalCents",
        plan_version as "planVersion",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from bnpl.plan
      where code = $1
      limit 1
    `;
    const r = await this.db.query<BnplPlan>(q, [c]);
    return r.rows[0] ?? null;
  }

  async upsertPlan(
    input: {
      code: string;
      name: string;
      termMonths: number;
      aprBps: number;
      feeBps: number;
      lateFeeCents: number;
      lateFeeCapCents: number;
      isActive: boolean;
      currency: string;
      minPrincipalCents: number;
      maxPrincipalCents: number;
      expectedPlanVersion?: number;
    },
    audit?: AuditCtx,
  ): Promise<BnplPlan> {
    const code = safeStr(input.code, 64).toUpperCase();
    if (!code) throw new BadRequestException("code required");

    return this.withAuditTx(audit, async (c) => {
      if (typeof input.expectedPlanVersion === "number") {
        const uq = `
          update bnpl.plan
          set
            name = $2,
            term_months = $3,
            apr_bps = $4,
            fee_bps = $5,
            late_fee_cents = $6,
            late_fee_cap_cents = $7,
            is_active = $8,
            currency = $9,
            min_principal_cents = $10,
            max_principal_cents = $11
          where code = $1
            and plan_version = $12
          returning
            id,
            code,
            name,
            term_months as "termMonths",
            apr_bps as "aprBps",
            fee_bps as "feeBps",
            late_fee_cents as "lateFeeCents",
            late_fee_cap_cents as "lateFeeCapCents",
            is_active as "isActive",
            currency,
            min_principal_cents as "minPrincipalCents",
            max_principal_cents as "maxPrincipalCents",
            plan_version as "planVersion",
            created_at as "createdAt",
            updated_at as "updatedAt"
        `;

        const ur = await c.query<BnplPlan>(uq, [
          code,
          input.name,
          input.termMonths,
          input.aprBps,
          input.feeBps,
          input.lateFeeCents,
          input.lateFeeCapCents,
          !!input.isActive,
          upper3(input.currency),
          input.minPrincipalCents,
          input.maxPrincipalCents,
          input.expectedPlanVersion,
        ]);

        if (ur.rowCount === 1) return ur.rows[0]!;

        const ex = await c.query<{ n: number }>(`select count(*)::int as n from bnpl.plan where code=$1`, [code]);
        if ((ex.rows[0]?.n ?? 0) === 0) throw new ConflictException(`Plan ${code} not found`);
        throw new ConflictException(`Plan ${code} was modified by someone else. Refresh and retry.`);
      }

      const iq = `
        insert into bnpl.plan (
          code, name, term_months, apr_bps, fee_bps, late_fee_cents, late_fee_cap_cents,
          is_active, currency, min_principal_cents, max_principal_cents
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        on conflict (code) do update set
          name = excluded.name,
          term_months = excluded.term_months,
          apr_bps = excluded.apr_bps,
          fee_bps = excluded.fee_bps,
          late_fee_cents = excluded.late_fee_cents,
          late_fee_cap_cents = excluded.late_fee_cap_cents,
          is_active = excluded.is_active,
          currency = excluded.currency,
          min_principal_cents = excluded.min_principal_cents,
          max_principal_cents = excluded.max_principal_cents
        returning
          id,
          code,
          name,
          term_months as "termMonths",
          apr_bps as "aprBps",
          fee_bps as "feeBps",
          late_fee_cents as "lateFeeCents",
          late_fee_cap_cents as "lateFeeCapCents",
          is_active as "isActive",
          currency,
          min_principal_cents as "minPrincipalCents",
          max_principal_cents as "maxPrincipalCents",
          plan_version as "planVersion",
          created_at as "createdAt",
          updated_at as "updatedAt"
      `;

      const ir = await c.query<BnplPlan>(iq, [
        code,
        input.name,
        input.termMonths,
        input.aprBps,
        input.feeBps,
        input.lateFeeCents,
        input.lateFeeCapCents,
        !!input.isActive,
        upper3(input.currency),
        input.minPrincipalCents,
        input.maxPrincipalCents,
      ]);

      return ir.rows[0]!;
    });
  }

  async setPlanActive(code: string, isActive: boolean, audit?: AuditCtx): Promise<void> {
    const c = safeStr(code, 64).toUpperCase();
    if (!c) throw new BadRequestException("code required");
    await this.withAuditTx(audit, async (tx) => {
      await tx.query(`update bnpl.plan set is_active = $2, updated_at = now() where code = $1`, [c, !!isActive]);
    });
  }

  // --- Governance upgrades ---

  async bulkSetPlansActive(
    audit: AuditCtx | undefined,
    codes: string[],
    isActive: boolean,
  ): Promise<{ updated: number }> {
    const arr = (codes ?? [])
      .map((c) => safeStr(c, 64).toUpperCase())
      .filter(Boolean);
    if (arr.length === 0) throw new BadRequestException("codes required");

    return this.withAuditTx(audit, async (c) => {
      const r = await c.query(
        `
        update bnpl.plan
        set is_active = $2, updated_at = now()
        where code = any($1::text[])
        `,
        [arr, !!isActive],
      );
      return { updated: r.rowCount ?? 0 };
    });
  }

  async listPlansGovernance(args: {
    currency?: string | null;
    activeOnly: boolean;
    includeExpired: boolean;
    includeFuture: boolean;
    limit: number;
  }): Promise<BnplPlan[]> {
    const limit = clamp(args.limit, 1, 200);
    const currency = args.currency ? upper3(args.currency) : null;

    // Default: show currently effective
    // includeFuture: allow effective_from > current_date
    // includeExpired: allow effective_to < current_date
    const q = `
      select
        id,
        code,
        name,
        term_months as "termMonths",
        apr_bps as "aprBps",
        fee_bps as "feeBps",
        late_fee_cents as "lateFeeCents",
        late_fee_cap_cents as "lateFeeCapCents",
        is_active as "isActive",
        currency,
        min_principal_cents as "minPrincipalCents",
        max_principal_cents as "maxPrincipalCents",
        plan_version as "planVersion",
        effective_from::text as "effectiveFrom",
        effective_to::text as "effectiveTo",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from bnpl.plan
      where
        ($1::char(3) is null or currency = $1::char(3))
        and ($2::boolean = false or is_active = true)
        and (
          $3::boolean = true
          or effective_from <= current_date
        )
        and (
          $4::boolean = true
          or effective_to is null
          or effective_to >= current_date
        )
      order by is_active desc, effective_from desc, term_months asc, code asc
      limit $5
    `;
    const r = await this.db.query<BnplPlan>(q, [
      currency,
      !!args.activeOnly,
      !!args.includeFuture,
      !!args.includeExpired,
      limit,
    ]);
    return r.rows;
  }

  async setPlanEffectiveDates(
    audit: AuditCtx | undefined,
    input: { code: string; effectiveFrom: string; effectiveTo: string | null; expectedPlanVersion?: number | null },
  ): Promise<BnplPlan> {
    const code = safeStr(input.code, 64).toUpperCase();
    if (!code) throw new BadRequestException("code required");

    const ef = safeStr(input.effectiveFrom, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ef)) throw new BadRequestException("effectiveFrom must be YYYY-MM-DD");

    const et = input.effectiveTo ? safeStr(input.effectiveTo, 10) : null;
    if (et && !/^\d{4}-\d{2}-\d{2}$/.test(et)) throw new BadRequestException("effectiveTo must be YYYY-MM-DD");
    if (et && et < ef) throw new BadRequestException("effectiveTo must be >= effectiveFrom");

    return this.withAuditTx(audit, async (c) => {
      if (typeof input.expectedPlanVersion === "number") {
        const r = await c.query<BnplPlan>(
          `
          update bnpl.plan
          set effective_from = $2::date,
              effective_to = $3::date,
              updated_at = now()
          where code = $1
            and plan_version = $4
          returning
            id,
            code,
            name,
            term_months as "termMonths",
            apr_bps as "aprBps",
            fee_bps as "feeBps",
            late_fee_cents as "lateFeeCents",
            late_fee_cap_cents as "lateFeeCapCents",
            is_active as "isActive",
            currency,
            min_principal_cents as "minPrincipalCents",
            max_principal_cents as "maxPrincipalCents",
            plan_version as "planVersion",
            effective_from::text as "effectiveFrom",
            effective_to::text as "effectiveTo",
            created_at as "createdAt",
            updated_at as "updatedAt"
          `,
          [code, ef, et, input.expectedPlanVersion],
        );

        if (r.rowCount === 1) return r.rows[0]!;
        const ex = await c.query<{ n: number }>(`select count(*)::int as n from bnpl.plan where code=$1`, [code]);
        if ((ex.rows[0]?.n ?? 0) === 0) throw new ConflictException(`Plan ${code} not found`);
        throw new ConflictException(`Plan ${code} was modified by someone else. Refresh and retry.`);
      }

      const r = await c.query<BnplPlan>(
        `
        update bnpl.plan
        set effective_from = $2::date,
            effective_to = $3::date,
            updated_at = now()
        where code = $1
        returning
          id,
          code,
          name,
          term_months as "termMonths",
          apr_bps as "aprBps",
          fee_bps as "feeBps",
          late_fee_cents as "lateFeeCents",
          late_fee_cap_cents as "lateFeeCapCents",
          is_active as "isActive",
          currency,
          min_principal_cents as "minPrincipalCents",
          max_principal_cents as "maxPrincipalCents",
          plan_version as "planVersion",
          effective_from::text as "effectiveFrom",
          effective_to::text as "effectiveTo",
          created_at as "createdAt",
          updated_at as "updatedAt"
        `,
        [code, ef, et],
      );

      if (r.rowCount !== 1) throw new NotFoundException(`Plan ${code} not found`);
      return r.rows[0]!;
    });
  }

  // ============================================================
  // Loans + installments
  // ============================================================

  async getLoanByOriginateKey(c: PoolClient, originateKey: string): Promise<BnplLoanRow | null> {
    const k = safeStr(originateKey, 200);
    if (!k) return null;

    const q = `
      select
        id,
        customer_id as "customerId",
        vendor_id as "vendorId",
        order_id as "orderId",
        currency,
        principal_cents as "principalCents",
        status,
        plan_id as "planId",
        snapshot_json as "snapshotJson",
        created_at as "createdAt"
      from bnpl.loan
      where originate_key = $1
      limit 1
    `;
    const r = await c.query<BnplLoanRow>(q, [k]);
    return r.rows[0] ?? null;
  }

  async getLoanForCustomer(c: PoolClient, loanId: string, customerId: string): Promise<BnplLoanRow> {
    const q = `
      select
        id,
        customer_id as "customerId",
        vendor_id as "vendorId",
        order_id as "orderId",
        currency,
        principal_cents as "principalCents",
        status,
        plan_id as "planId",
        snapshot_json as "snapshotJson",
        created_at as "createdAt"
      from bnpl.loan
      where id = $1::uuid and customer_id = $2
      limit 1
    `;
    const r = await c.query<BnplLoanRow>(q, [loanId, customerId]);
    const row = r.rows[0];
    if (!row) throw new NotFoundException("Loan not found");
    return row;
  }

  async createLoan(
    c: PoolClient,
    input: {
      originateKey: string;
      customerId: string;
      vendorId: string | null;
      orderId: string;
      currency: string;
      principalCents: number;
      status: LoanStatus;
      planId: string;
      snapshotJson: any;
      autopayEnabled: boolean;
    },
  ): Promise<BnplLoanRow> {
    const q = `
      insert into bnpl.loan (
        originate_key,
        customer_id,
        vendor_id,
        order_id,
        currency,
        principal_cents,
        status,
        plan_id,
        snapshot_json,
        autopay_enabled
      )
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)
      returning
        id,
        customer_id as "customerId",
        vendor_id as "vendorId",
        order_id as "orderId",
        currency,
        principal_cents as "principalCents",
        status,
        plan_id as "planId",
        snapshot_json as "snapshotJson",
        created_at as "createdAt"
    `;
    const r = await c.query<BnplLoanRow>(q, [
      safeStr(input.originateKey, 200),
      input.customerId,
      input.vendorId,
      safeStr(input.orderId, 140),
      upper3(input.currency),
      input.principalCents,
      input.status,
      input.planId,
      JSON.stringify(input.snapshotJson ?? {}),
      !!input.autopayEnabled,
    ]);
    return r.rows[0]!;
  }

  async createInstallments(
    c: PoolClient,
    loanId: string,
    schedule: Array<{
      installmentNo: number;
      dueDate: string; // YYYY-MM-DD
      principalCents: number;
      feeCents: number;
      interestCents: number;
      lateFeeCents: number;
      amountCents: number;
    }>,
  ): Promise<BnplInstallmentRow[]> {
    if (!schedule.length) return [];

    const nos = schedule.map((x) => x.installmentNo);
    const due = schedule.map((x) => x.dueDate);
    const p = schedule.map((x) => x.principalCents);
    const f = schedule.map((x) => x.feeCents);
    const it = schedule.map((x) => x.interestCents);
    const lf = schedule.map((x) => x.lateFeeCents);
    const amt = schedule.map((x) => x.amountCents);

    const q = `
      insert into bnpl.installment (
        loan_id,
        installment_no,
        due_date,
        status,
        principal_cents,
        fee_cents,
        interest_cents,
        late_fee_cents,
        amount_cents,
        paid_cents
      )
      select
        $1::uuid,
        x.installment_no,
        x.due_date::date,
        'scheduled',
        x.principal_cents,
        x.fee_cents,
        x.interest_cents,
        x.late_fee_cents,
        x.amount_cents,
        0
      from unnest(
        $2::int[],
        $3::text[],
        $4::bigint[],
        $5::bigint[],
        $6::bigint[],
        $7::bigint[],
        $8::bigint[]
      ) as x(
        installment_no,
        due_date,
        principal_cents,
        fee_cents,
        interest_cents,
        late_fee_cents,
        amount_cents
      )
      returning
        id,
        loan_id as "loanId",
        installment_no as "installmentNo",
        due_date::text as "dueDate",
        status,
        amount_cents as "amountCents",
        principal_cents as "principalCents",
        fee_cents as "feeCents",
        interest_cents as "interestCents",
        late_fee_cents as "lateFeeCents",
        paid_cents as "paidCents",
        paid_at::timestamptz as "paidAt"
    `;
    const r = await c.query<BnplInstallmentRow>(q, [loanId, nos, due, p, f, it, lf, amt]);
    return r.rows;
  }

  async listInstallmentsByLoanId(c: PoolClient, loanId: string): Promise<BnplInstallmentRow[]> {
    const q = `
      select
        id,
        loan_id as "loanId",
        installment_no as "installmentNo",
        due_date::text as "dueDate",
        status,
        amount_cents as "amountCents",
        principal_cents as "principalCents",
        fee_cents as "feeCents",
        interest_cents as "interestCents",
        late_fee_cents as "lateFeeCents",
        paid_cents as "paidCents",
        paid_at::timestamptz as "paidAt"
      from bnpl.installment
      where loan_id = $1::uuid
      order by installment_no asc
    `;
    const r = await c.query<BnplInstallmentRow>(q, [loanId]);
    return r.rows;
  }

  async lockLoan(c: PoolClient, loanId: string): Promise<void> {
    await c.query(`select 1 from bnpl.loan where id = $1::uuid for update`, [loanId]);
  }

  async listInstallmentsForUpdate(c: PoolClient, loanId: string): Promise<InstallmentForUpdate[]> {
    const q = `
      select
        id,
        loan_id as "loanId",
        installment_no as "installmentNo",
        due_date::text as "dueDate",
        status,
        amount_cents as "amountCents",
        principal_cents as "principalCents",
        fee_cents as "feeCents",
        interest_cents as "interestCents",
        late_fee_cents as "lateFeeCents",
        paid_cents as "paidCents",
        paid_at::timestamptz as "paidAt"
      from bnpl.installment
      where loan_id = $1::uuid
      order by installment_no asc
      for update
    `;
    const r = await c.query<InstallmentForUpdate>(q, [loanId]);
    return r.rows;
  }

  async updateInstallmentPaid(
    c: PoolClient,
    args: { installmentId: string; paidCents: number; status: string; paidAt: string | null },
  ): Promise<void> {
    const q = `
      update bnpl.installment
      set
        paid_cents = $2,
        status = $3,
        paid_at = $4::timestamptz
      where id = $1::uuid
    `;
    await c.query(q, [args.installmentId, args.paidCents, safeStr(args.status, 40), args.paidAt]);
  }

  async setLoanStatusTx(c: PoolClient, loanId: string, status: string): Promise<void> {
    const s = safeStr(status, 40);
    if (!s) throw new BadRequestException("status required");
    await c.query(`update bnpl.loan set status = $2, updated_at = now() where id = $1::uuid`, [loanId, s]);
  }

  // ============================================================
  // CUSTOMER: list loans (TX)
  // ============================================================

  async customerListLoansTx(
    c: PoolClient,
    args: {
      customerId: string;
      limit: number;
      offset: number;
      status?: string | null;
      currency?: string | null;
      orderId?: string | null;
      vendorId?: string | null;
    },
  ): Promise<{ items: CustomerLoanListRow[]; total: number }> {
    const customerId = safeStr(args.customerId, 80);
    if (!customerId) throw new BadRequestException("customerId required");

    const limit = clampInt(args.limit, 1, 200);
    const offset = clampInt(args.offset, 0, 50_000);

    const status = args.status ? safeStr(args.status, 40) : null;
    const currency = args.currency ? upper3(args.currency) : null;
    const orderId = args.orderId ? safeStr(args.orderId, 140) : null;
    const vendorId = args.vendorId ? safeStr(args.vendorId, 80) : null;

    const rows = await c.query<CustomerLoanListRow>(
      `
      select
        id::text as "id",
        order_id::text as "orderId",
        vendor_id::text as "vendorId",
        currency::text as "currency",
        principal_cents::bigint as "principalCents",
        status::text as "status",
        created_at::timestamptz as "createdAt",
        autopay_enabled as "autopayEnabled"
      from bnpl.loan
      where customer_id = $1
        and ($2::text is null or status = $2)
        and ($3::char(3) is null or currency = $3::char(3))
        and ($4::text is null or order_id = $4)
        and ($5::uuid is null or vendor_id = $5::uuid)
      order by created_at desc
      limit $6 offset $7
      `,
      [customerId, status, currency, orderId, vendorId, limit, offset],
    );

    const count = await c.query<{ n: number }>(
      `
      select count(*)::int as n
      from bnpl.loan
      where customer_id = $1
        and ($2::text is null or status = $2)
        and ($3::char(3) is null or currency = $3::char(3))
        and ($4::text is null or order_id = $4)
        and ($5::uuid is null or vendor_id = $5::uuid)
      `,
      [customerId, status, currency, orderId, vendorId],
    );

    return { items: rows.rows, total: count.rows[0]?.n ?? 0 };
  }

  // ============================================================
  // CUSTOMER: get loan + installments + payments (TX)
  // ============================================================

  async customerGetLoanFullTx(c: PoolClient, args: { customerId: string; loanId: string }) {
    const customerId = safeStr(args.customerId, 80);
    const loanId = safeStr(args.loanId, 80);
    if (!customerId) throw new BadRequestException("customerId required");
    if (!loanId) throw new BadRequestException("loanId required");

    const loan = await this.getLoanForCustomer(c, loanId, customerId);
    const installments = await this.listInstallmentsByLoanId(c, loan.id);
    const payments = await this.customerListPaymentsTx(c, { customerId, loanId: loan.id, limit: 50 });

    return { loan, installments, payments };
  }

  // ============================================================
  // CUSTOMER: toggle autopay (TX)
  // ============================================================

  async customerSetAutopayTx(
    c: PoolClient,
    args: { customerId: string; loanId: string; enabled: boolean },
  ): Promise<{ loanId: string; autopayEnabled: boolean }> {
    const customerId = safeStr(args.customerId, 80);
    const loanId = safeStr(args.loanId, 80);
    if (!customerId) throw new BadRequestException("customerId required");
    if (!loanId) throw new BadRequestException("loanId required");

    const r = await c.query<{ loanId: string; autopayEnabled: boolean }>(
      `
      update bnpl.loan
      set autopay_enabled = $3, updated_at = now()
      where id = $1::uuid and customer_id = $2
      returning id::text as "loanId", autopay_enabled as "autopayEnabled"
      `,
      [loanId, customerId, !!args.enabled],
    );

    if (r.rowCount !== 1) throw new NotFoundException("Loan not found");
    return r.rows[0]!;
  }

  // ============================================================
  // CUSTOMER: pick installment (TX)
  // ============================================================

  async customerGetInstallmentPickTx(
    c: PoolClient,
    args: { customerId: string; loanId: string; installmentId: string | null; forUpdate?: boolean },
  ): Promise<CustomerInstallmentPickRow> {
    const customerId = safeStr(args.customerId, 80);
    const loanId = safeStr(args.loanId, 80);
    const installmentId = args.installmentId ? safeStr(args.installmentId, 80) : null;
    if (!customerId) throw new BadRequestException("customerId required");
    if (!loanId) throw new BadRequestException("loanId required");

    // ensure ownership (no info leak)
    await this.getLoanForCustomer(c, loanId, customerId);

    const suffix = args.forUpdate ? "for update" : "";

    if (installmentId) {
      const r = await c.query<CustomerInstallmentPickRow>(
        `
        select
          i.id::text as "id",
          i.loan_id::text as "loanId",
          i.installment_no as "installmentNo",
          i.due_date::text as "dueDate",
          i.status::text as "status",
          i.amount_cents::bigint as "amountCents",
          i.paid_cents::bigint as "paidCents"
        from bnpl.installment i
        join bnpl.loan l on l.id = i.loan_id
        where i.id = $1::uuid
          and l.id = $2::uuid
          and l.customer_id = $3
        ${suffix}
        `,
        [installmentId, loanId, customerId],
      );
      const row = r.rows[0];
      if (!row) throw new NotFoundException("Installment not found");
      return row;
    }

    const r = await c.query<CustomerInstallmentPickRow>(
      `
      select
        i.id::text as "id",
        i.loan_id::text as "loanId",
        i.installment_no as "installmentNo",
        i.due_date::text as "dueDate",
        i.status::text as "status",
        i.amount_cents::bigint as "amountCents",
        i.paid_cents::bigint as "paidCents"
      from bnpl.installment i
      join bnpl.loan l on l.id = i.loan_id
      where l.id = $1::uuid
        and l.customer_id = $2
        and i.status <> 'paid'
      order by i.installment_no asc
      limit 1
      ${suffix}
      `,
      [loanId, customerId],
    );
    const row = r.rows[0];
    if (!row) throw new BadRequestException("no payable installments");
    return row;
  }

  // ============================================================
  // CUSTOMER: list payments (TX)
  // ============================================================

  async customerListPaymentsTx(c: PoolClient, args: { customerId: string; loanId: string; limit: number }): Promise<CustomerPaymentRow[]> {
    const customerId = safeStr(args.customerId, 80);
    const loanId = safeStr(args.loanId, 80);
    if (!customerId) throw new BadRequestException("customerId required");
    if (!loanId) throw new BadRequestException("loanId required");

    const limit = clampInt(args.limit, 1, 200);

    const r = await c.query<CustomerPaymentRow>(
      `
      select
        id::text as "id",
        loan_id::text as "loanId",
        customer_id::text as "customerId",
        currency::text as "currency",
        amount_cents::bigint as "amountCents",
        provider::text as "provider",
        provider_event_id::text as "providerEventId",
        provider_ref::text as "providerRef",
        status::text as "status",
        created_at::timestamptz as "createdAt"
      from bnpl.payment
      where loan_id = $1::uuid
        and customer_id = $2
      order by created_at desc
      limit $3
      `,
      [loanId, customerId, limit],
    );

    return r.rows;
  }

  // ============================================================
  // CUSTOMER: payment idempotency by provider_event_id (TX)
  // ============================================================

  async getPaymentByProviderEventIdTx(c: PoolClient, providerEventId: string): Promise<CustomerPaymentRow | null> {
    const peid = safeStr(providerEventId, 220);
    if (!peid) throw new BadRequestException("providerEventId required");

    const r = await c.query<CustomerPaymentRow>(
      `
      select
        id::text as "id",
        loan_id::text as "loanId",
        customer_id::text as "customerId",
        currency::text as "currency",
        amount_cents::bigint as "amountCents",
        provider::text as "provider",
        provider_event_id::text as "providerEventId",
        provider_ref::text as "providerRef",
        status::text as "status",
        created_at::timestamptz as "createdAt"
      from bnpl.payment
      where provider_event_id = $1
      limit 1
      `,
      [peid],
    );

    return r.rows[0] ?? null;
  }

  // ============================================================
  // ✅ CUSTOMER: get payment (by id) + receipt + statement (TX)
  // ============================================================

  async customerGetPaymentTx(c: PoolClient, args: { customerId: string; paymentId: string }): Promise<CustomerPaymentRow> {
    const customerId = safeStr(args.customerId, 80);
    const paymentId = safeStr(args.paymentId, 80);
    if (!customerId) throw new BadRequestException("customerId required");
    if (!paymentId) throw new BadRequestException("paymentId required");

    const r = await c.query<CustomerPaymentRow>(
      `
      select
        id::text as "id",
        loan_id::text as "loanId",
        customer_id::text as "customerId",
        currency::text as "currency",
        amount_cents::bigint as "amountCents",
        provider::text as "provider",
        provider_event_id::text as "providerEventId",
        provider_ref::text as "providerRef",
        status::text as "status",
        created_at::timestamptz as "createdAt"
      from bnpl.payment
      where id = $1::uuid
        and customer_id = $2
      limit 1
      `,
      [paymentId, customerId],
    );

    const row = r.rows[0];
    if (!row) throw new NotFoundException("Payment not found");
    return row;
  }

  async customerGetReceiptTx(c: PoolClient, args: { customerId: string; paymentId: string }): Promise<CustomerReceipt> {
    const payment = await this.customerGetPaymentTx(c, args);

    const tot = await c.query<{
      amount: string;
      principal: string;
      vend: string;
      plat: string;
      heldVend: string;
    }>(
      `
      select
        coalesce(sum(a.amount_cents),0)::bigint as amount,
        coalesce(sum(a.principal_cents),0)::bigint as principal,
        coalesce(sum(a.vendor_earned_cents),0)::bigint as vend,
        coalesce(sum(a.platform_fee_cents),0)::bigint as plat,
        coalesce(sum(a.vendor_earned_cents) filter (where a.is_held = true),0)::bigint as "heldVend"
      from bnpl.allocation a
      where a.payment_id = $1::uuid
        and a.customer_id = $2::uuid
      `,
      [payment.id, args.customerId],
    );

    const row = tot.rows[0] ?? ({} as any);
    return {
      payment,
      allocationTotals: {
        amountCents: Number(row.amount ?? 0),
        principalCents: Number(row.principal ?? 0),
        vendorEarnedCents: Number(row.vend ?? 0),
        platformFeeCents: Number(row.plat ?? 0),
        heldVendorEarnedCents: Number(row.heldVend ?? 0),
      },
    };
  }

  async customerGetStatementTx(c: PoolClient, args: { customerId: string; month: string }): Promise<CustomerStatement> {
    const customerId = safeStr(args.customerId, 80);
    const month = safeStr(args.month, 7);
    if (!customerId) throw new BadRequestException("customerId required");
    if (!/^\d{4}-\d{2}$/.test(month)) throw new BadRequestException("month must be YYYY-MM");

    const { from, to } = monthRange(month);

    const pays = await c.query<{
      id: string;
      loanId: string;
      currency: string;
      amountCents: number;
      provider: string;
      providerEventId: string;
      providerRef: string | null;
      status: string;
      createdAt: string;
    }>(
      `
      select
        p.id::text as id,
        p.loan_id::text as "loanId",
        p.currency::text as currency,
        p.amount_cents::bigint as "amountCents",
        p.provider::text as provider,
        p.provider_event_id::text as "providerEventId",
        p.provider_ref::text as "providerRef",
        p.status::text as status,
        p.created_at::timestamptz as "createdAt"
      from bnpl.payment p
      where p.customer_id = $1::uuid
        and p.created_at >= ($2::date)::timestamptz
        and p.created_at <  (($3::date)::timestamptz)
      order by p.created_at asc
      `,
      [customerId, from, to],
    );

    const totals = await c.query<{
      amount: string;
      principal: string;
      vend: string;
      plat: string;
      heldVend: string;
    }>(
      `
      select
        coalesce(sum(a.amount_cents),0)::bigint as amount,
        coalesce(sum(a.principal_cents),0)::bigint as principal,
        coalesce(sum(a.vendor_earned_cents),0)::bigint as vend,
        coalesce(sum(a.platform_fee_cents),0)::bigint as plat,
        coalesce(sum(a.vendor_earned_cents) filter (where a.is_held = true),0)::bigint as "heldVend"
      from bnpl.allocation a
      where a.customer_id = $1::uuid
        and a.created_at >= ($2::date)::timestamptz
        and a.created_at <  (($3::date)::timestamptz)
      `,
      [customerId, from, to],
    );

    const t = totals.rows[0] ?? ({} as any);

    return {
      month,
      from,
      to,
      payments: pays.rows,
      totals: {
        amountCents: Number(t.amount ?? 0),
        principalCents: Number(t.principal ?? 0),
        vendorEarnedCents: Number(t.vend ?? 0),
        platformFeeCents: Number(t.plat ?? 0),
        heldVendorEarnedCents: Number(t.heldVend ?? 0),
      },
    };
  }

  // ============================================================
  // ADMIN helpers (legacy kept)
  // ============================================================

  async adminGetLoanForUpdate(c: PoolClient, loanId: string): Promise<any | null> {
    const r = await c.query(
      `
      select *
      from bnpl.loan
      where id = $1
      for update
      `,
      [loanId],
    );
    return r.rows[0] ?? null;
  }

  async adminSetLoanStatus(c: PoolClient, loanId: string, status: string): Promise<void> {
    await this.setLoanStatusTx(c, loanId, status);
  }

  async adminListLoansTx(c: PoolClient, args: { limit: number; offset: number; status?: string }) {
    const limit = Math.max(1, Math.min(args.limit, 500));
    const offset = Math.max(0, Number(args.offset ?? 0) || 0);

    const r = await c.query(
      `
      select *
      from bnpl.loan
      where ($3::text is null or status = $3)
      order by created_at desc
      limit $1 offset $2
      `,
      [limit, offset, args.status ?? null],
    );

    return r.rows;
  }

  // ============================================================
  // ✅ ADMIN OPS: filtered listing + detail + overdue
  // ============================================================

  async adminListLoansFiltered(args: {
    limit: number;
    offset: number;
    status?: string | null;
    customerId?: string | null;
    vendorId?: string | null;
    orderId?: string | null;
    from?: string | null; // YYYY-MM-DD
    to?: string | null; // YYYY-MM-DD
    overdueOnly?: boolean;
  }): Promise<{ rows: AdminLoanListRow[]; limit: number; offset: number }> {
    const limit = clampInt(args.limit, 1, 200);
    const offset = clampInt(args.offset, 0, 50_000);

    const status = args.status ? safeText(args.status, 40) : null;
    const customerId = args.customerId ? safeText(args.customerId, 80) : null;
    const vendorId = args.vendorId ? safeText(args.vendorId, 80) : null;
    const orderId = args.orderId ? safeText(args.orderId, 140) : null;

    const from = args.from ? safeIsoDate(args.from) : null;
    const to = args.to ? safeIsoDate(args.to) : null;

    if (args.from && !from) throw new BadRequestException("from must be YYYY-MM-DD");
    if (args.to && !to) throw new BadRequestException("to must be YYYY-MM-DD");

    const overdueOnly = !!args.overdueOnly;

    // Loan rollups from installments (fast)
    const sql = `
      with base as (
        select
          l.id,
          l.customer_id,
          l.vendor_id,
          l.order_id,
          l.currency,
          l.principal_cents,
          l.status,
          l.autopay_enabled,
          l.created_at,
          l.updated_at
        from bnpl.loan l
        where ($1::text is null or l.status = $1)
          and ($2::uuid is null or l.customer_id = $2::uuid)
          and ($3::uuid is null or l.vendor_id = $3::uuid)
          and ($4::text is null or l.order_id = $4)
          and ($5::date is null or l.created_at >= ($5::date)::timestamptz)
          and ($6::date is null or l.created_at <  (($6::date + 1)::timestamptz))
        order by l.created_at desc
        limit $7 offset $8
      ),
      inst as (
        select
          i.loan_id,
          sum(i.amount_cents)::bigint as total_due_cents,
          sum(i.paid_cents)::bigint as total_paid_cents,
          min(i.due_date) filter (where i.paid_cents < i.amount_cents and i.status in ('scheduled','due','overdue')) as next_due_date,
          bool_or(i.due_date < current_date and i.paid_cents < i.amount_cents) as is_overdue
        from bnpl.installment i
        where i.loan_id in (select id from base)
        group by i.loan_id
      )
      select
        b.id::text as id,
        b.customer_id::text as "customerId",
        b.vendor_id::text as "vendorId",
        b.order_id::text as "orderId",
        b.currency::text as currency,
        b.principal_cents::bigint as "principalCents",
        b.status::text as status,
        b.autopay_enabled as "autopayEnabled",
        b.created_at::timestamptz as "createdAt",
        b.updated_at::timestamptz as "updatedAt",
        coalesce(inst.total_due_cents,0)::bigint as "totalDueCents",
        coalesce(inst.total_paid_cents,0)::bigint as "totalPaidCents",
        inst.next_due_date::text as "nextDueDate",
        coalesce(inst.is_overdue,false) as "isOverdue"
      from base b
      left join inst on inst.loan_id = b.id
      where ($9::boolean = false or coalesce(inst.is_overdue,false) = true)
      order by b.created_at desc
    `;

    const r = await this.db.query<AdminLoanListRow>(sql, [
      status,
      customerId,
      vendorId,
      orderId,
      from,
      to,
      limit,
      offset,
      overdueOnly,
    ]);

    return { rows: r.rows, limit, offset };
  }

  async adminGetLoanDetailTx(c: PoolClient, loanId: string): Promise<AdminLoanDetailRow> {
    const lid = safeStr(loanId, 80);
    if (!lid) throw new BadRequestException("loanId required");

    const loan = await c.query<BnplLoanRow>(
      `
      select
        id,
        customer_id as "customerId",
        vendor_id as "vendorId",
        order_id as "orderId",
        currency,
        principal_cents as "principalCents",
        status,
        plan_id as "planId",
        snapshot_json as "snapshotJson",
        created_at as "createdAt"
      from bnpl.loan
      where id = $1::uuid
      limit 1
      `,
      [lid],
    );
    const l = loan.rows[0];
    if (!l) throw new NotFoundException("Loan not found");

    const installments = await this.listInstallmentsByLoanId(c, l.id);
    const payments = await c.query<CustomerPaymentRow>(
      `
      select
        id::text as "id",
        loan_id::text as "loanId",
        customer_id::text as "customerId",
        currency::text as "currency",
        amount_cents::bigint as "amountCents",
        provider::text as "provider",
        provider_event_id::text as "providerEventId",
        provider_ref::text as "providerRef",
        status::text as "status",
        created_at::timestamptz as "createdAt"
      from bnpl.payment
      where loan_id = $1::uuid
      order by created_at desc
      limit 200
      `,
      [l.id],
    );

    const totals = await c.query<{ captured: string; allocated: string }>(
      `
      select
        coalesce(sum(p.amount_cents) filter (where p.status = 'captured'), 0)::bigint as captured,
        coalesce(sum(p.amount_cents) filter (where p.is_allocated = true), 0)::bigint as allocated
      from bnpl.payment p
      where p.loan_id = $1::uuid
      `,
      [l.id],
    );

    return {
      loan: l,
      installments,
      payments: payments.rows,
      totals: {
        totalCapturedCents: Number(totals.rows[0]?.captured ?? 0),
        totalAllocatedCents: Number(totals.rows[0]?.allocated ?? 0),
      },
    };
  }

  async adminListOverdue(args: {
    vendorId?: string | null;
    customerId?: string | null;
    limit: number;
    offset: number;
  }): Promise<{ rows: AdminOverdueRow[]; limit: number; offset: number }> {
    const limit = clampInt(args.limit, 1, 200);
    const offset = clampInt(args.offset, 0, 50_000);

    const vendorId = args.vendorId ? safeText(args.vendorId, 80) : null;
    const customerId = args.customerId ? safeText(args.customerId, 80) : null;

    const r = await this.db.query<AdminOverdueRow>(
      `
      select
        i.id::text as "installmentId",
        l.id::text as "loanId",
        l.order_id::text as "orderId",
        l.customer_id::text as "customerId",
        l.vendor_id::text as "vendorId",
        l.currency::text as "currency",
        i.due_date::text as "dueDate",
        i.amount_cents::bigint as "amountCents",
        i.paid_cents::bigint as "paidCents",
        i.status::text as "status"
      from bnpl.installment i
      join bnpl.loan l on l.id = i.loan_id
      where i.due_date < current_date
        and i.paid_cents < i.amount_cents
        and i.status in ('scheduled','due','overdue','partial')
        and ($1::uuid is null or l.vendor_id = $1::uuid)
        and ($2::uuid is null or l.customer_id = $2::uuid)
      order by i.due_date asc, i.id asc
      limit $3 offset $4
      `,
      [vendorId, customerId, limit, offset],
    );

    return { rows: r.rows, limit, offset };
  }

  /**
   * Status transitions are applied inside an audited TX.
   * If expectedStatus is provided, enforce it to avoid “lost update”.
   */
  async adminSetLoanStatusTx(
    c: PoolClient,
    audit: AuditCtx | undefined,
    args: { loanId: string; status: string; expectedStatus?: string | null; note?: string | null },
  ): Promise<{ loanId: string; status: string }> {
    const lid = safeStr(args.loanId, 80);
    const s = safeStr(args.status, 40);
    const expected = args.expectedStatus ? safeStr(args.expectedStatus, 40) : null;
    if (!lid) throw new BadRequestException("loanId required");
    if (!s) throw new BadRequestException("status required");

    // lock row
    const row = await c.query<{ status: string }>(
      `select status::text as status from bnpl.loan where id=$1::uuid for update`,
      [lid],
    );
    if (row.rowCount !== 1) throw new NotFoundException("Loan not found");
    const current = String(row.rows[0]!.status);

    if (expected && current !== expected) {
      throw new ConflictException(`status changed (expected ${expected}, got ${current})`);
    }

    await c.query(`update bnpl.loan set status=$2, updated_at=now() where id=$1::uuid`, [lid, s]);

    // auditable outbox entry (optional). Keeping it as bnpl.event for now.
    await c.query(
      `
      insert into bnpl.event(type, loan_id, provider, payload_json, meta_json, status, available_at, attempts, handler, external_key)
      values (
        'admin.loan.status_changed',
        $1::uuid,
        'platform',
        jsonb_build_object('loanId',$1::text,'from',$2::text,'to',$3::text,'at',now()),
        jsonb_build_object('note',$4::text),
        'pending',
        now(),
        0,
        'admin_ops',
        ('admin_status:'||$1::text||':'||$3::text||':'||to_char(now(),'YYYYMMDDHH24MISSMS'))
      )
      on conflict (external_key) do nothing
      `,
      [lid, current, s, args.note ?? null],
    );

    // touch audit ctx variables (if provided) by doing it inside withAuditTx at service layer.
    // (this method is intentionally Tx-scoped and does not start its own audit tx)

    return { loanId: lid, status: s };
  }

  async adminApplyLateFeeTx(
    c: PoolClient,
    audit: AuditCtx | undefined,
    args: { installmentId: string; lateFeeCents?: number | null; note?: string | null },
  ): Promise<{ installmentId: string; lateFeeCents: number }> {
    const iid = safeStr(args.installmentId, 80);
    if (!iid) throw new BadRequestException("installmentId required");

    const inst = await c.query<{ late_fee_cents: string; loan_id: string }>(
      `select late_fee_cents::bigint as late_fee_cents, loan_id::text as loan_id from bnpl.installment where id=$1::uuid for update`,
      [iid],
    );
    if (inst.rowCount !== 1) throw new NotFoundException("Installment not found");

    const current = Number(inst.rows[0]!.late_fee_cents ?? 0);
    const loanId = String(inst.rows[0]!.loan_id);

    // If override not provided, keep current (or delinquency job sets it).
    const next = typeof args.lateFeeCents === "number" ? clamp(args.lateFeeCents, 0, 2_000_000_000) : current;

    await c.query(`update bnpl.installment set late_fee_cents=$2, updated_at=now() where id=$1::uuid`, [iid, next]);

    await c.query(
      `
      insert into bnpl.event(type, loan_id, provider, payload_json, meta_json, status, available_at, attempts, handler, external_key)
      values (
        'admin.installment.late_fee_set',
        $1::uuid,
        'platform',
        jsonb_build_object('loanId',$1::text,'installmentId',$2::text,'lateFeeCents',$3::bigint,'at',now()),
        jsonb_build_object('note',$4::text),
        'pending',
        now(),
        0,
        'admin_ops',
        ('admin_latefee:'||$2::text||':'||to_char(now(),'YYYYMMDDHH24MISSMS'))
      )
      on conflict (external_key) do nothing
      `,
      [loanId, iid, next, args.note ?? null],
    );

    return { installmentId: iid, lateFeeCents: next };
  }

  // ============================================================
  // ✅ ADMIN: list loans + full loan (includes outbox rows for that loan)
  // ============================================================

  async adminListLoans(args: {
    limit: number;
    offset: number;
    status: string | null;
    customerId: string | null;
    vendorId: string | null;
    orderId: string | null;
    from: string | null; // YYYY-MM-DD
    to: string | null; // YYYY-MM-DD
  }): Promise<{ rows: AdminLoanListRow[]; total: number; limit: number; offset: number }> {
    const limit = clampInt(args.limit, 1, 500);
    const offset = clampInt(args.offset, 0, 200_000);

    const status = args.status ? safeText(args.status, 40) : null;
    const customerId = args.customerId ? safeText(args.customerId, 80) : null;
    const vendorId = args.vendorId ? safeText(args.vendorId, 80) : null;
    const orderId = args.orderId ? safeText(args.orderId, 140) : null;

    const from = args.from ? safeIsoDate(args.from) : null;
    const to = args.to ? safeIsoDate(args.to) : null;
    if (args.from && !from) throw new BadRequestException("from must be YYYY-MM-DD");
    if (args.to && !to) throw new BadRequestException("to must be YYYY-MM-DD");

    // This method returns basic fields; rollups are returned as zeros/nulls for UI convenience.
    const rows = await this.db.query<AdminLoanListRow>(
      `
      select
        l.id::text as id,
        l.customer_id::text as "customerId",
        l.vendor_id::text as "vendorId",
        l.order_id::text as "orderId",
        l.currency::text as currency,
        l.principal_cents::bigint as "principalCents",
        l.status::text as status,
        l.autopay_enabled as "autopayEnabled",
        l.created_at::timestamptz as "createdAt",
        l.updated_at::timestamptz as "updatedAt",
        0::bigint as "totalDueCents",
        0::bigint as "totalPaidCents",
        null::text as "nextDueDate",
        false as "isOverdue"
      from bnpl.loan l
      where ($1::text is null or l.status = $1)
        and ($2::uuid is null or l.customer_id = $2::uuid)
        and ($3::uuid is null or l.vendor_id = $3::uuid)
        and ($4::text is null or l.order_id = $4)
        and ($5::date is null or l.created_at >= ($5::date)::timestamptz)
        and ($6::date is null or l.created_at <  (($6::date + 1)::timestamptz))
      order by l.created_at desc
      limit $7 offset $8
      `,
      [status, customerId, vendorId, orderId, from, to, limit, offset],
    );

    const count = await this.db.query<{ n: number }>(
      `
      select count(*)::int as n
      from bnpl.loan l
      where ($1::text is null or l.status = $1)
        and ($2::uuid is null or l.customer_id = $2::uuid)
        and ($3::uuid is null or l.vendor_id = $3::uuid)
        and ($4::text is null or l.order_id = $4)
        and ($5::date is null or l.created_at >= ($5::date)::timestamptz)
        and ($6::date is null or l.created_at <  (($6::date + 1)::timestamptz))
      `,
      [status, customerId, vendorId, orderId, from, to],
    );

    return { rows: rows.rows, total: count.rows[0]?.n ?? 0, limit, offset };
  }

  async adminGetLoanFull(loanId: string): Promise<AdminLoanFull> {
    const lid = safeStr(loanId, 80);
    if (!lid) throw new BadRequestException("loanId required");

    return this.withTx(async (c) => {
      const loanR = await c.query<BnplLoanRow>(
        `
        select
          id,
          customer_id as "customerId",
          vendor_id as "vendorId",
          order_id as "orderId",
          currency,
          principal_cents as "principalCents",
          status,
          plan_id as "planId",
          snapshot_json as "snapshotJson",
          created_at as "createdAt"
        from bnpl.loan
        where id = $1::uuid
        limit 1
        `,
        [lid],
      );
      const loan = loanR.rows[0];
      if (!loan) throw new NotFoundException("Loan not found");

      const installments = await this.listInstallmentsByLoanId(c, lid);

      const payments = await c.query<CustomerPaymentRow>(
        `
        select
          id::text as "id",
          loan_id::text as "loanId",
          customer_id::text as "customerId",
          currency::text as "currency",
          amount_cents::bigint as "amountCents",
          provider::text as "provider",
          provider_event_id::text as "providerEventId",
          provider_ref::text as "providerRef",
          status::text as "status",
          created_at::timestamptz as "createdAt"
        from bnpl.payment
        where loan_id = $1::uuid
        order by created_at desc
        limit 200
        `,
        [lid],
      );

      const events = await c.query(
        `
        select
          id::text as id,
          type::text as type,
          status::text as status,
          handler::text as handler,
          attempts::int as attempts,
          available_at::timestamptz as "availableAt",
          created_at::timestamptz as "createdAt",
          processed_at::timestamptz as "processedAt",
          provider::text as provider,
          provider_event_id::text as "providerEventId",
          external_key::text as "externalKey",
          last_error::text as "lastError"
        from bnpl.event
        where loan_id = $1::uuid
        order by created_at desc
        limit 500
        `,
        [lid],
      );

      return { loan, installments, payments: payments.rows, events: events.rows };
    });
  }

  // ============================================================
  // ✅ ADMIN: outbox/queues views + retry
  // ============================================================

  async adminListOutbox(args: {
    handler: string;
    status?: string | null;
    limit: number;
    offset: number;
  }): Promise<{ rows: AdminOutboxListRow[]; total: number; limit: number; offset: number }> {
    const handler = safeStr(args.handler, 80);
    if (!handler) throw new BadRequestException("handler required");

    const status = args.status ? safeText(args.status, 20) : null;
    const limit = clampInt(args.limit, 1, 500);
    const offset = clampInt(args.offset, 0, 200_000);

    const rows = await this.db.query<AdminOutboxListRow>(
      `
      select
        id::text as id,
        type::text as type,
        status::text as status,
        handler::text as handler,
        attempts::int as attempts,
        available_at::timestamptz as "availableAt",
        created_at::timestamptz as "createdAt",
        processed_at::timestamptz as "processedAt",
        locked_until::timestamptz as "lockedUntil",
        locked_by::text as "lockedBy",
        provider::text as provider,
        provider_event_id::text as "providerEventId",
        external_key::text as "externalKey",
        last_error::text as "lastError"
      from bnpl.event
      where handler = $1
        and ($2::text is null or status = $2)
      order by available_at asc, id asc
      limit $3 offset $4
      `,
      [handler, status, limit, offset],
    );

    const count = await this.db.query<{ n: number }>(
      `
      select count(*)::int as n
      from bnpl.event
      where handler = $1
        and ($2::text is null or status = $2)
      `,
      [handler, status],
    );

    return { rows: rows.rows, total: count.rows[0]?.n ?? 0, limit, offset };
  }

  async adminRetryOutboxEvent(audit: AuditCtx | undefined, eventId: string, opts: { availableNow: boolean }) {
    const id = safeStr(eventId, 80);
    if (!id) throw new BadRequestException("eventId required");

    await this.withAuditTx(audit, async (c) => {
      const r = await c.query(
        `
        update bnpl.event
        set
          status = 'pending',
          available_at = case when $2::boolean = true then now() else available_at end,
          locked_until = null,
          locked_by = null,
          last_error = null
        where id = $1::uuid
        returning id
        `,
        [id, !!opts.availableNow],
      );
      if (r.rowCount !== 1) throw new NotFoundException("Event not found");
    });

    return { retried: true };
  }

  // recon views (read-only)
  async adminCapturedNotAllocated(): Promise<any[]> {
    const r = await this.db.query(
      `select * from bnpl.v_payment_captured_not_allocated order by created_at asc limit 500`,
    );
    return r.rows;
  }

  async adminAllocationMissingLedgerEvent(): Promise<any[]> {
    const r = await this.db.query(
      `select * from bnpl.v_allocation_missing_ledger_event order by created_at asc limit 500`,
    );
    return r.rows;
  }

  // ============================================================
  // ✅ COMPAT: old vendor listing shape (PoolClient-scoped)
  // ============================================================

  async vendorListLoansTx(c: PoolClient, args: { vendorId: string; limit: number; offset: number }): Promise<any[]> {
    const limit = clamp(args.limit, 1, 200);
    const offset = Math.max(0, Number(args.offset ?? 0) || 0);

    const r = await c.query(
      `
      select *
      from bnpl.loan
      where vendor_id = $1
      order by created_at desc
      limit $2 offset $3
      `,
      [args.vendorId, limit, offset],
    );
    return r.rows;
  }

  async vendorGetLoanTx(c: PoolClient, loanId: string, vendorId: string): Promise<any | null> {
    const r = await c.query(
      `
      select *
      from bnpl.loan
      where id = $1 and vendor_id = $2
      limit 1
      `,
      [loanId, vendorId],
    );
    return r.rows[0] ?? null;
  }

  // ============================================================
  // Payments + Settlement helpers
  // ============================================================

  async insertPayment(
    c: PoolClient,
    input: {
      loanId: string;
      customerId: string;
      currency: string;
      amountCents: number;
      provider: string;
      providerEventId: string;
      providerRef?: string | null;
      status: "captured" | "initiated";
      metaJson?: any;
    },
  ): Promise<BnplPaymentRow> {
    const q = `
      insert into bnpl.payment (
        loan_id,
        customer_id,
        currency,
        amount_cents,
        provider,
        provider_event_id,
        provider_ref,
        status,
        meta_json
      )
      values ($1::uuid,$2,$3::char(3),$4,$5,$6,$7,$8,$9::jsonb)
      returning
        id,
        loan_id as "loanId",
        customer_id as "customerId",
        currency,
        amount_cents as "amountCents",
        provider,
        provider_event_id as "providerEventId",
        provider_ref as "providerRef",
        status,
        created_at as "createdAt"
    `;
    const r = await c.query<BnplPaymentRow>(q, [
      input.loanId,
      input.customerId,
      upper3(input.currency),
      input.amountCents,
      safeStr(input.provider, 40),
      safeStr(input.providerEventId, 200),
      input.providerRef ? safeStr(input.providerRef, 200) : null,
      safeStr(input.status, 40),
      JSON.stringify(input.metaJson ?? {}),
    ]);
    return r.rows[0]!;
  }

  async listUnallocatedPayments(c: PoolClient, args: { limit: number }): Promise<BnplPaymentForSettlement[]> {
    const limit = clamp(args.limit, 1, 200);
    const q = `
      select
        id,
        loan_id as "loanId",
        customer_id as "customerId",
        currency,
        amount_cents as "amountCents",
        provider,
        provider_event_id as "providerEventId",
        status,
        is_allocated as "isAllocated",
        created_at as "createdAt"
      from bnpl.payment
      where status = 'captured'
        and is_allocated = false
      order by created_at asc
      limit $1
    `;
    const r = await c.query<BnplPaymentForSettlement>(q, [limit]);
    return r.rows;
  }

  async getPaymentForUpdate(c: PoolClient, paymentId: string): Promise<BnplPaymentForSettlement> {
    const q = `
      select
        id,
        loan_id as "loanId",
        customer_id as "customerId",
        currency,
        amount_cents as "amountCents",
        provider,
        provider_event_id as "providerEventId",
        status,
        is_allocated as "isAllocated",
        created_at as "createdAt"
      from bnpl.payment
      where id = $1::uuid
      for update
    `;
    const r = await c.query<BnplPaymentForSettlement>(q, [paymentId]);
    const row = r.rows[0];
    if (!row) throw new NotFoundException("Payment not found");
    return row;
  }

  async markPaymentAllocated(c: PoolClient, paymentId: string): Promise<void> {
    await c.query(
      `update bnpl.payment set is_allocated = true, allocated_at = now() where id = $1::uuid and is_allocated = false`,
      [paymentId],
    );
  }

  // ============================================================
  // Provider processed marker (for webhook idempotency)
  // ============================================================

  async markEventProcessed(c: PoolClient, providerEventId: string): Promise<void> {
    const peid = safeStr(providerEventId, 200);
    if (!peid) throw new BadRequestException("providerEventId required");
    await c.query(
      `update bnpl.event set processed_at = now() where provider_event_id = $1 and processed_at is null`,
      [peid],
    );
  }

  // ============================================================
  // Events (idempotent by provider_event_id when present)
  // ============================================================

  async createEventOnce(
    c: PoolClient,
    input: {
      type: string;

      loanId?: string | null;
      paymentId?: string | null;
      customerId?: string | null;

      providerEventId?: string | null;
      provider?: string | null;
      providerRef?: string | null;

      payload?: any;
      meta?: any;

      handler?: string | null;
      externalKey?: string | null;
      availableAt?: Date | null;
    },
  ): Promise<boolean> {
    const type = safeStr(input.type, 120);
    if (!type) throw new BadRequestException("type required");

    const providerEventId = safeNullableStr(input.providerEventId, 200);
    const provider = safeNullableStr(input.provider, 60);
    const providerRef = safeNullableStr(input.providerRef, 200);

    const handler = safeNullableStr(input.handler, 80);
    const externalKey = safeNullableStr(input.externalKey, 200);
    const availableAt = input.availableAt ?? null;

    const q = `
      insert into bnpl.event (
        type,
        loan_id,
        payment_id,
        customer_id,

        provider_event_id,
        provider,
        provider_ref,

        payload_json,
        meta_json,

        status,
        available_at,

        handler,
        external_key
      )
      values (
        $1,
        $2::uuid,
        $3::uuid,
        $4::uuid,

        $5,
        $6,
        $7,

        $8::jsonb,
        $9::jsonb,

        'pending',
        coalesce($10::timestamptz, now()),

        $11,
        $12
      )
      on conflict (provider_event_id) do nothing
      returning id
    `;

    const r = await c.query<{ id: string }>(q, [
      type,
      input.loanId ?? null,
      input.paymentId ?? null,
      input.customerId ?? null,

      providerEventId,
      provider,
      providerRef,

      JSON.stringify(input.payload ?? {}),
      JSON.stringify(input.meta ?? {}),

      availableAt ? toIso(availableAt) : null,
      handler,
      externalKey,
    ]);

    return r.rowCount === 1;
  }

  async adminEvent(
    c: PoolClient,
    input: {
      type: string;
      loanId?: string | null;
      paymentId?: string | null;
      customerId?: string | null;

      providerEventId: string; // idempotency key
      metaJson?: any;
      payload?: any;
    },
  ): Promise<boolean> {
    const providerEventId = safeStr(input.providerEventId, 200);
    if (!providerEventId) throw new BadRequestException("providerEventId required");

    return this.createEventOnce(c, {
      type: input.type,
      loanId: input.loanId ?? null,
      paymentId: input.paymentId ?? null,
      customerId: input.customerId ?? null,
      providerEventId,
      provider: "platform",
      providerRef: null,
      payload: input.payload ?? {},
      meta: input.metaJson ?? {},
    });
  }

  // ============================================================
  // OUTBOX (matches your exact bnpl.event columns)
  // ============================================================

  async enqueueOutboxEvent(input: {
    type: string;
    handler: string;
    externalKey: string;

    loanId?: string | null;
    paymentId?: string | null;
    customerId?: string | null;

    provider?: string | null;
    providerRef?: string | null;
    providerEventId?: string | null;

    payload: Record<string, any>;
    meta?: Record<string, any>;

    availableAt?: Date;
  }): Promise<{ enqueued: boolean; id: string | null }> {
    const type = safeStr(input.type, 120);
    const handler = safeStr(input.handler, 80);
    const externalKey = safeStr(input.externalKey, 200);
    if (!type) throw new BadRequestException("type required");
    if (!handler) throw new BadRequestException("handler required");
    if (!externalKey) throw new BadRequestException("externalKey required");

    const q = `
      insert into bnpl.event (
        type,
        handler,
        external_key,

        loan_id,
        payment_id,
        customer_id,

        provider,
        provider_ref,
        provider_event_id,

        payload_json,
        meta_json,

        status,
        available_at,
        attempts
      )
      values (
        $1,$2,$3,
        $4::uuid,$5::uuid,$6::uuid,
        $7,$8,$9,
        $10::jsonb,$11::jsonb,
        'pending', coalesce($12::timestamptz, now()), 0
      )
      on conflict (external_key) do nothing
      returning id::text as id
    `;

    const r = await this.withTx((c) =>
      c.query<{ id: string }>(q, [
        type,
        handler,
        externalKey,

        input.loanId ?? null,
        input.paymentId ?? null,
        input.customerId ?? null,

        safeNullableStr(input.provider, 60),
        safeNullableStr(input.providerRef, 200),
        safeNullableStr(input.providerEventId, 200),

        JSON.stringify(input.payload ?? {}),
        JSON.stringify(input.meta ?? {}),

        input.availableAt ? toIso(input.availableAt) : null,
      ]),
    );

    return { enqueued: r.rowCount === 1, id: r.rows[0]?.id ?? null };
  }

  async pickOutboxBatch(args: {
    handler: string;
    workerId: string;
    limit: number;
    lockMs: number;
    now: Date;
  }): Promise<BnplOutboxEventRow[]> {
    const handler = safeStr(args.handler, 80);
    const workerId = safeStr(args.workerId, 120);
    const limit = clamp(args.limit, 1, 500);
    const lockSeconds = clamp(Math.floor(args.lockMs / 1000), 3, 3600);
    if (!handler) throw new BadRequestException("handler required");
    if (!workerId) throw new BadRequestException("workerId required");

    const q = `
      with pick as (
        select id
        from bnpl.event
        where handler = $1
          and status in ('pending','failed')
          and available_at <= $2::timestamptz
          and (locked_until is null or locked_until <= $2::timestamptz)
        order by available_at asc, id asc
        limit $3
        for update skip locked
      )
      update bnpl.event e
      set
        status = 'processing',
        locked_until = $2::timestamptz + make_interval(secs => $4::int),
        locked_by = $5
      from pick
      where e.id = pick.id
      returning e.*
    `;

    const r = await this.withTx((c) =>
      c.query<BnplOutboxRow>(q, [handler, toIso(args.now), limit, lockSeconds, workerId]),
    );

    return r.rows.map(mapOutboxRow);
  }

  async markOutboxDone(
    id: string,
    args: { audit: AuditCtx; handler: string; workerId: string; resultMeta?: any },
  ): Promise<void> {
    const eid = safeStr(id, 64);
    if (!eid) throw new BadRequestException("id required");

    await this.withAuditTx(args.audit, async (c) => {
      await c.query(
        `
        update bnpl.event
        set
          status = 'done',
          processed_at = now(),
          locked_until = null,
          locked_by = null,
          last_error = null,
          handler = $2,
          result_meta = $3::jsonb
        where id = $1::uuid
        `,
        [eid, safeStr(args.handler, 80), JSON.stringify(args.resultMeta ?? {})],
      );
    });
  }

  async markOutboxRetry(
    id: string,
    args: {
      audit: AuditCtx;
      handler: string;
      workerId: string;
      attempts: number;
      lastError: string;
      availableAt: Date;
      resultMeta?: any;
    },
  ): Promise<void> {
    const eid = safeStr(id, 64);
    if (!eid) throw new BadRequestException("id required");

    const handler = safeStr(args.handler, 80);
    const workerId = safeStr(args.workerId, 120);

    await this.withAuditTx(args.audit, async (c) => {
      await c.query(
        `
        update bnpl.event
        set
          status = 'failed',
          attempts = $2::int,
          available_at = $3::timestamptz,
          locked_until = null,
          locked_by = null,
          last_error = $4,
          handler = $5,
          result_meta = $6::jsonb
        where id = $1::uuid
        `,
        [
          eid,
          clamp(args.attempts, 0, 10_000),
          toIso(args.availableAt),
          safeStr(args.lastError, 2000),
          handler,
          JSON.stringify(args.resultMeta ?? {}),
        ],
      );
    });

    this.log.warn(`outbox retry id=${eid} handler=${handler} by=${workerId} attempts=${args.attempts}`);
  }

  async markOutboxFailed(
    id: string,
    args: {
      audit: AuditCtx;
      handler: string;
      workerId: string;
      attempts: number;
      lastError: string;
      resultMeta?: any;
      permanent: boolean;
    },
  ): Promise<void> {
    const eid = safeStr(id, 64);
    if (!eid) throw new BadRequestException("id required");

    const handler = safeStr(args.handler, 80);
    const workerId = safeStr(args.workerId, 120);

    await this.withAuditTx(args.audit, async (c) => {
      await c.query(
        `
        update bnpl.event
        set
          status = 'failed',
          attempts = $2::int,
          locked_until = null,
          locked_by = null,
          last_error = $3,
          handler = $4,
          result_meta = $5::jsonb,
          available_at = case when $6::boolean = true then now() + make_interval(secs => 31536000) else available_at end
        where id = $1::uuid
        `,
        [
          eid,
          clamp(args.attempts, 0, 10_000),
          safeStr(args.lastError, 2000),
          handler,
          JSON.stringify(args.resultMeta ?? {}),
          !!args.permanent,
        ],
      );
    });

    this.log.error(`outbox failed id=${eid} handler=${handler} by=${workerId} permanent=${args.permanent}`);
  }

  // ============================================================
  // Legacy helpers kept (compat)
  // ============================================================

  async enqueueEvent(input: {
    type: string;
    payload: Record<string, any>;
    handler: string;
    externalKey: string;
    availableAt?: Date;

    loanId?: string | null;
    paymentId?: string | null;
    customerId?: string | null;
    provider?: string | null;
    providerRef?: string | null;
    meta?: any;
  }): Promise<{ enqueued: boolean; id?: string }> {
    const out = await this.enqueueOutboxEvent({
      type: input.type,
      handler: input.handler,
      externalKey: input.externalKey,
      loanId: input.loanId ?? null,
      paymentId: input.paymentId ?? null,
      customerId: input.customerId ?? null,
      provider: input.provider ?? "platform",
      providerRef: input.providerRef ?? null,
      providerEventId: null,
      payload: input.payload ?? {},
      meta: (input.meta ?? {}) as Record<string, any>,
      availableAt: input.availableAt,
    });

    if (!out.enqueued) return { enqueued: false };
    return { enqueued: true, id: out.id ?? undefined };
  }

  async dequeueLedgerEvents(args: { limit: number }): Promise<
    Array<{
      id: string;
      type: string;
      createdAt: string;
      payload: any;
      handler: string | null;
      status: string;
      availableAt: string;
      attempts: number;
      externalKey: string | null;
    }>
  > {
    const workerId = `api:${process.pid}`;
    const events = await this.pickOutboxBatch({
      handler: "ledger_forwarder",
      workerId,
      limit: clamp(args.limit, 1, 200),
      lockMs: 60_000,
      now: new Date(),
    });

    return events.map((e) => ({
      id: e.id,
      type: e.type,
      createdAt: e.createdAt,
      payload: e.payloadJson,
      handler: e.handler,
      status: e.status,
      availableAt: e.availableAt,
      attempts: e.attempts,
      externalKey: e.externalKey,
    }));
  }

  async markEventDone(id: string, meta: { ledgerPosted: boolean; ledgerTxnId: string | null }) {
    await this.db.query(
      `
      update bnpl.event
      set
        status='done',
        processed_at = now(),
        locked_until = null,
        locked_by = null,
        last_error = null,
        result_meta = $2::jsonb
      where id = $1::uuid
      `,
      [safeStr(id, 64), JSON.stringify(meta ?? {})],
    );
  }

  async markEventFailed(id: string, err: string) {
    const eid = safeStr(id, 64);
    const msg = safeStr(err, 2000);

    await this.db.query(
      `
      update bnpl.event
      set
        status='failed',
        attempts = attempts + 1,
        last_error = $2,
        locked_until = null,
        locked_by = null,
        available_at = now() + make_interval(secs =>
          least(600, greatest(5, power(2, least(attempts, 10))::int))
        )
      where id = $1::uuid
      `,
      [eid, msg],
    );
  }

  // ============================================================
  // MAPPING: BNPL event -> ledger txn (stub/guarded)
  // ============================================================

  async mapEventToLedgerTxn(ev: { externalKey: string | null; payload: any }) {
    if (!ev.externalKey) throw new Error("event missing externalKey");

    const p = ev.payload ?? {};
    if (!p.currency || !p.memo || !Array.isArray(p.entries)) {
      throw new Error("invalid payload for ledger.forward");
    }

    return {
      externalKey: ev.externalKey,
      at: new Date(),
      currency: String(p.currency).toUpperCase(),
      memo: String(p.memo),
      entries: p.entries,
      meta: p.meta ?? null,
    };
  }

  // ============================================================
  // ✅ VENDOR: list loans (scoped, fast rollup)
  // ============================================================

  async vendorListLoans(vendorId: string, q: VendorLoanListQuery): Promise<{ rows: VendorLoanListRow[]; limit: number; offset: number }> {
    const vid = safeStr(vendorId, 80);
    if (!vid) throw new BadRequestException("vendorId required");

    const limit = clampInt(q.limit, 1, 200);
    const offset = clampInt(q.offset, 0, 50_000);

    const status = safeText(q.status, 40);
    const orderId = safeText(q.orderId, 140);
    const customerId = safeText(q.customerId, 80);

    const sql = `
      with loan_base as (
        select
          l.id as "loanId",
          l.order_id as "orderId",
          l.customer_id as "customerId",
          l.vendor_id as "vendorId",
          l.currency,
          l.principal_cents as "principalCents",
          l.status,
          l.autopay_enabled as "autopayEnabled",
          l.created_at as "createdAt"
        from bnpl.loan l
        where l.vendor_id = $1::uuid
          and ($2::text is null or l.status = $2)
          and ($3::text is null or l.order_id = $3)
          and ($4::uuid is null or l.customer_id = $4::uuid)
        order by l.created_at desc
        limit $5 offset $6
      ),
      inst as (
        select
          i.loan_id as "loanId",
          sum(i.amount_cents)::bigint as "totalDueCents",
          sum(i.paid_cents)::bigint as "totalPaidCents",
          min(i.due_date) filter (where i.status in ('scheduled','due','overdue') and i.paid_cents < i.amount_cents) as "nextDueDate",
          min(i.amount_cents - i.paid_cents) filter (where i.status in ('scheduled','due','overdue') and i.paid_cents < i.amount_cents) as "nextDueAmountCents",
          bool_or(i.due_date < current_date and i.paid_cents < i.amount_cents) as "isOverdue"
        from bnpl.installment i
        where i.loan_id in (select "loanId" from loan_base)
        group by i.loan_id
      )
      select
        b."loanId"::text as "loanId",
        b."orderId"::text as "orderId",
        b."customerId"::text as "customerId",
        b."vendorId"::text as "vendorId",
        b.currency::text as "currency",
        b."principalCents"::bigint as "principalCents",
        b.status::text as "status",
        b."autopayEnabled" as "autopayEnabled",
        b."createdAt"::timestamptz as "createdAt",
        coalesce(inst."totalDueCents", 0)::bigint as "totalDueCents",
        coalesce(inst."totalPaidCents", 0)::bigint as "totalPaidCents",
        inst."nextDueDate"::text as "nextDueDate",
        inst."nextDueAmountCents"::bigint as "nextDueAmountCents",
        coalesce(inst."isOverdue", false) as "isOverdue"
      from loan_base b
      left join inst on inst."loanId" = b."loanId"
      order by b."createdAt" desc
    `;

    const r = await this.db.query<VendorLoanListRow>(sql, [vid, status, orderId, customerId, limit, offset]);
    return { rows: r.rows, limit, offset };
  }

  // ============================================================
  // ✅ VENDOR: loan detail (scoped)
  // ============================================================

  async vendorGetLoanDetail(vendorId: string, loanId: string): Promise<VendorLoanDetail> {
    const vid = safeStr(vendorId, 80);
    const lid = safeStr(loanId, 80);
    if (!vid) throw new BadRequestException("vendorId required");
    if (!lid) throw new BadRequestException("invalid loanId");

    return this.withTx(async (c) => {
      const loan = await c.query<BnplLoanRow>(
        `
        select
          id,
          customer_id as "customerId",
          vendor_id as "vendorId",
          order_id as "orderId",
          currency,
          principal_cents as "principalCents",
          status,
          plan_id as "planId",
          snapshot_json as "snapshotJson",
          created_at as "createdAt"
        from bnpl.loan
        where id = $1::uuid and vendor_id = $2::uuid
        limit 1
        `,
        [lid, vid],
      );

      const row = loan.rows[0];
      if (!row) throw new NotFoundException("Loan not found");

      const inst = await c.query<BnplInstallmentRow>(
        `
        select
          id,
          loan_id as "loanId",
          installment_no as "installmentNo",
          due_date::text as "dueDate",
          status,
          amount_cents as "amountCents",
          principal_cents as "principalCents",
          fee_cents as "feeCents",
          interest_cents as "interestCents",
          late_fee_cents as "lateFeeCents",
          paid_cents as "paidCents",
          paid_at::timestamptz as "paidAt"
        from bnpl.installment
        where loan_id = $1::uuid
        order by installment_no asc
        `,
        [lid],
      );

      const payTotals = await c.query<{ captured: string; allocated: string }>(
        `
        select
          coalesce(sum(p.amount_cents) filter (where p.status = 'captured'), 0)::bigint as captured,
          coalesce(sum(p.amount_cents) filter (where p.is_allocated = true), 0)::bigint as allocated
        from bnpl.payment p
        where p.loan_id = $1::uuid
        `,
        [lid],
      );

      return {
        loan: row,
        installments: inst.rows,
        paymentTotals: {
          totalCapturedCents: Number(payTotals.rows[0]?.captured ?? 0),
          totalAllocatedCents: Number(payTotals.rows[0]?.allocated ?? 0),
        },
      };
    });
  }

  // ============================================================
  // ✅ VENDOR: settlements summary (from allocations)
  // ============================================================

  async vendorSettlementSummary(vendorId: string, from: string, to: string): Promise<VendorSettlementSummary> {
    const vid = safeStr(vendorId, 80);
    if (!vid) throw new BadRequestException("vendorId required");

    const f = safeIsoDate(from);
    const t = safeIsoDate(to);
    if (!f || !t) throw new BadRequestException("from/to must be YYYY-MM-DD");

    const r = await this.db.query<{
      currency: string;
      amount: string;
      principal: string;
      vend: string;
      plat: string;
      held: string;
      cnt: string;
      orders: string;
      customers: string;
    }>(
      `
      select
        currency,
        coalesce(sum(amount_cents),0)::bigint as amount,
        coalesce(sum(principal_cents),0)::bigint as principal,
        coalesce(sum(vendor_earned_cents),0)::bigint as vend,
        coalesce(sum(platform_fee_cents),0)::bigint as plat,
        coalesce(sum(vendor_earned_cents) filter (where is_held = true),0)::bigint as held,
        count(*)::int as cnt,
        count(distinct order_id)::int as orders,
        count(distinct customer_id)::int as customers
      from bnpl.allocation
      where vendor_id = $1::uuid
        and created_at >= ($2::date)::timestamptz
        and created_at <  (($3::date + 1)::timestamptz)
      group by currency
      `,
      [vid, f, t],
    );

    const row = r.rows[0];
    return {
      currency: row?.currency ?? "XOF",
      from: f,
      to: t,
      amountCents: Number(row?.amount ?? 0),
      principalCents: Number(row?.principal ?? 0),
      vendorEarnedCents: Number(row?.vend ?? 0),
      platformFeeCents: Number(row?.plat ?? 0),
      heldVendorEarnedCents: Number(row?.held ?? 0),
      allocationsCount: Number(row?.cnt ?? 0),
      distinctOrders: Number(row?.orders ?? 0),
      distinctCustomers: Number(row?.customers ?? 0),
    };
  }

  async vendorSettlementEntries(args: {
    vendorId: string;
    from: string;
    to: string;
    limit: number;
    offset: number;
  }): Promise<{ rows: VendorSettlementEntry[]; limit: number; offset: number }> {
    const vid = safeStr(args.vendorId, 80);
    if (!vid) throw new BadRequestException("vendorId required");

    const limit = clampInt(args.limit, 1, 200);
    const offset = clampInt(args.offset, 0, 50_000);
    const f = safeIsoDate(args.from);
    const t = safeIsoDate(args.to);
    if (!f || !t) throw new BadRequestException("from/to must be YYYY-MM-DD");

    const r = await this.db.query<VendorSettlementEntry>(
      `
      select
        id::text as id,
        created_at::timestamptz as "createdAt",
        order_id as "orderId",
        loan_id::text as "loanId",
        payment_id::text as "paymentId",
        installment_id::text as "installmentId",
        currency,
        kind,
        amount_cents as "amountCents",
        principal_cents as "principalCents",
        vendor_earned_cents as "vendorEarnedCents",
        platform_fee_cents as "platformFeeCents",
        is_held as "isHeld",
        hold_reason as "holdReason"
      from bnpl.allocation
      where vendor_id = $1::uuid
        and created_at >= ($2::date)::timestamptz
        and created_at <  (($3::date + 1)::timestamptz)
      order by created_at desc
      limit $4 offset $5
      `,
      [vid, f, t, limit, offset],
    );

    return { rows: r.rows, limit, offset };
  }

  // ============================================================
  // ✅ Vendor benefits aggregates
  // ============================================================

  async vendorBenefitsDaily(vendorId: string, from: string, to: string): Promise<VendorBenefitsSummaryRow[]> {
    const vid = safeStr(vendorId, 80);
    if (!vid) throw new BadRequestException("vendorId required");

    const f = safeIsoDate(from);
    const t = safeIsoDate(to);
    if (!f || !t) throw new BadRequestException("from/to must be YYYY-MM-DD");

    const r = await this.db.query<VendorBenefitsSummaryRow>(
      `
      select
        day::text as day,
        amount_cents as "amountCents",
        vendor_earned_cents as "vendorEarnedCents",
        held_vendor_earned_cents as "heldVendorEarnedCents",
        allocations_count as "allocationsCount",
        distinct_customers as "distinctCustomers",
        distinct_orders as "distinctOrders"
      from bnpl.vendor_benefit_daily
      where vendor_id = $1::uuid
        and day >= $2::date
        and day <= $3::date
      order by day asc
      `,
      [vid, f, t],
    );
    return r.rows;
  }

  async vendorBenefitsByProduct(args: {
    vendorId: string;
    from: string;
    to: string;
    limit: number;
    offset: number;
  }): Promise<{ rows: VendorBenefitsByProductRow[]; limit: number; offset: number }> {
    const vid = safeStr(args.vendorId, 80);
    if (!vid) throw new BadRequestException("vendorId required");

    const limit = clampInt(args.limit, 1, 200);
    const offset = clampInt(args.offset, 0, 50_000);
    const f = safeIsoDate(args.from);
    const t = safeIsoDate(args.to);
    if (!f || !t) throw new BadRequestException("from/to must be YYYY-MM-DD");

    const r = await this.db.query<VendorBenefitsByProductRow>(
      `
      select
        product_id as "productId",
        sum(amount_cents)::bigint as "amountCents",
        sum(vendor_earned_cents)::bigint as "vendorEarnedCents",
        sum(held_vendor_earned_cents)::bigint as "heldVendorEarnedCents",
        sum(allocations_count)::int as "allocationsCount",
        sum(distinct_customers)::int as "distinctCustomers"
      from bnpl.vendor_benefit_product_daily
      where vendor_id = $1::uuid
        and day >= $2::date
        and day <= $3::date
      group by product_id
      order by "vendorEarnedCents" desc
      limit $4 offset $5
      `,
      [vid, f, t, limit, offset],
    );

    return { rows: r.rows, limit, offset };
  }

  async vendorBenefitsByCustomer(args: {
    vendorId: string;
    from: string;
    to: string;
    limit: number;
    offset: number;
  }): Promise<{ rows: VendorBenefitsByCustomerRow[]; limit: number; offset: number }> {
    const vid = safeStr(args.vendorId, 80);
    if (!vid) throw new BadRequestException("vendorId required");

    const limit = clampInt(args.limit, 1, 200);
    const offset = clampInt(args.offset, 0, 50_000);
    const f = safeIsoDate(args.from);
    const t = safeIsoDate(args.to);
    if (!f || !t) throw new BadRequestException("from/to must be YYYY-MM-DD");

    const r = await this.db.query<VendorBenefitsByCustomerRow>(
      `
      select
        customer_id::text as "customerId",
        sum(amount_cents)::bigint as "amountCents",
        sum(vendor_earned_cents)::bigint as "vendorEarnedCents",
        sum(held_vendor_earned_cents)::bigint as "heldVendorEarnedCents",
        sum(allocations_count)::int as "allocationsCount",
        sum(distinct_orders)::int as "distinctOrders"
      from bnpl.vendor_benefit_customer_daily
      where vendor_id = $1::uuid
        and day >= $2::date
        and day <= $3::date
      group by customer_id
      order by "vendorEarnedCents" desc
      limit $4 offset $5
      `,
      [vid, f, t, limit, offset],
    );

    return { rows: r.rows, limit, offset };
  }

  // ============================================================
  // ✅ Disputes
  // ============================================================

  async vendorCreateDispute(
    audit: AuditCtx | undefined,
    input: {
      vendorId: string;
      orderId: string;
      loanId?: string | null;
      customerId?: string | null;
      reason: string;
      details?: string | null;
    },
  ): Promise<VendorDisputeRow> {
    const vendorId = safeStr(input.vendorId, 80);
    const orderId = safeStr(input.orderId, 140);
    const reason = safeStr(input.reason, 200);
    const details = input.details ? safeStr(input.details, 2000) : null;

    if (!vendorId || !orderId || !reason) throw new BadRequestException("missing required fields");

    return this.withAuditTx(audit, async (c) => {
      const r = await c.query<VendorDisputeRow>(
        `
        insert into bnpl.dispute (
          vendor_id, order_id, loan_id, customer_id,
          reason, details, status, hold_settlement,
          created_by_vendor_id,
          created_at, updated_at
        )
        values (
          $1::uuid, $2, $3::uuid, $4::uuid,
          $5, $6, 'open', false,
          $1::uuid,
          now(), now()
        )
        returning
          id::text as id,
          vendor_id::text as "vendorId",
          order_id as "orderId",
          loan_id::text as "loanId",
          customer_id::text as "customerId",
          reason,
          details,
          status,
          hold_settlement as "holdSettlement",
          created_at::timestamptz as "createdAt",
          updated_at::timestamptz as "updatedAt",
          resolved_at::timestamptz as "resolvedAt"
        `,
        [vendorId, orderId, input.loanId ?? null, input.customerId ?? null, reason, details],
      );

      return r.rows[0]!;
    });
  }

  async vendorListDisputes(args: { vendorId: string; status?: string; limit: number; offset: number }): Promise<{ rows: VendorDisputeRow[]; limit: number; offset: number }> {
    const vid = safeStr(args.vendorId, 80);
    if (!vid) throw new BadRequestException("vendorId required");

    const limit = clampInt(args.limit, 1, 200);
    const offset = clampInt(args.offset, 0, 50_000);
    const status = safeText(args.status, 30);

    const r = await this.db.query<VendorDisputeRow>(
      `
      select
        id::text as id,
        vendor_id::text as "vendorId",
        order_id as "orderId",
        loan_id::text as "loanId",
        customer_id::text as "customerId",
        reason,
        details,
        status,
        hold_settlement as "holdSettlement",
        created_at::timestamptz as "createdAt",
        updated_at::timestamptz as "updatedAt",
        resolved_at::timestamptz as "resolvedAt"
      from bnpl.dispute
      where vendor_id = $1::uuid
        and ($2::text is null or status = $2)
      order by created_at desc
      limit $3 offset $4
      `,
      [vid, status, limit, offset],
    );

    return { rows: r.rows, limit, offset };
  }

  async vendorGetDispute(vendorId: string, disputeId: string): Promise<VendorDisputeRow> {
    const vid = safeStr(vendorId, 80);
    const id = safeStr(disputeId, 80);
    if (!vid) throw new BadRequestException("vendorId required");
    if (!id) throw new BadRequestException("invalid id");

    const r = await this.db.query<VendorDisputeRow>(
      `
      select
        id::text as id,
        vendor_id::text as "vendorId",
        order_id as "orderId",
        loan_id::text as "loanId",
        customer_id::text as "customerId",
        reason,
        details,
        status,
        hold_settlement as "holdSettlement",
        created_at::timestamptz as "createdAt",
        updated_at::timestamptz as "updatedAt",
        resolved_at::timestamptz as "resolvedAt"
      from bnpl.dispute
      where vendor_id = $1::uuid and id = $2::uuid
      limit 1
      `,
      [vid, id],
    );

    const row = r.rows[0];
    if (!row) throw new NotFoundException("Dispute not found");
    return row;
  }

  // ============================================================
  // ✅ Admin dispute controls (hold + status)
  // ============================================================

  async adminSetDisputeHold(audit: AuditCtx | undefined, disputeId: string, hold: boolean, reason?: string | null) {
    const id = safeStr(disputeId, 80);
    if (!id) throw new BadRequestException("invalid disputeId");

    const holdReason = reason ? safeStr(reason, 200) : null;

    await this.withAuditTx(audit, async (c) => {
      const r = await c.query(
        `
        update bnpl.dispute
        set hold_settlement = $2,
            updated_at = now()
        where id = $1::uuid
        returning id
        `,
        [id, !!hold],
      );
      if (r.rowCount !== 1) throw new NotFoundException("Dispute not found");

      if (hold) {
        await c.query(
          `
          update bnpl.allocation
          set is_held = true,
              hold_reason = coalesce($2, hold_reason)
          where order_id in (select order_id from bnpl.dispute where id = $1::uuid)
          `,
          [id, holdReason],
        );
      }
    });
  }

  async adminSetDisputeStatus(audit: AuditCtx | undefined, disputeId: string, status: string) {
    const id = safeStr(disputeId, 80);
    const s = safeStr(status, 30);
    if (!id) throw new BadRequestException("invalid disputeId");
    if (!["open", "under_review", "resolved", "rejected"].includes(s)) {
      throw new BadRequestException("invalid status");
    }

    await this.withAuditTx(audit, async (c) => {
      const r = await c.query(
        `
        update bnpl.dispute
        set status = $2,
            resolved_at = case when $2 in ('resolved','rejected') then now() else resolved_at end,
            updated_at = now()
        where id = $1::uuid
        returning id
        `,
        [id, s],
      );
      if (r.rowCount !== 1) throw new NotFoundException("Dispute not found");
    });
  }

  // ============================================================
  // ✅ Benefits job checkpoint helpers
  // ============================================================

  async getJobState(name: string): Promise<{ lastAllocationCreatedAt: string }> {
    const n = safeStr(name, 80);
    if (!n) throw new BadRequestException("name required");

    return this.withTx(async (c) => {
      await c.query(
        `
        insert into bnpl.job_state(name) values ($1)
        on conflict (name) do nothing
        `,
        [n],
      );

      const r = await c.query<{ last_allocation_created_at: string }>(
        `
        select last_allocation_created_at::timestamptz as last_allocation_created_at
        from bnpl.job_state
        where name = $1
        limit 1
        `,
        [n],
      );

      const row = r.rows[0];
      return { lastAllocationCreatedAt: String(row?.last_allocation_created_at ?? "1970-01-01T00:00:00Z") };
    });
  }

  async setJobState(name: string, lastAllocationCreatedAtIso: string): Promise<void> {
    const n = safeStr(name, 80);
    if (!n) throw new BadRequestException("name required");
    const ts = safeStr(lastAllocationCreatedAtIso, 64);
    if (!ts) throw new BadRequestException("ts required");

    await this.db.query(
      `
      update bnpl.job_state
      set last_allocation_created_at = $2::timestamptz,
          updated_at = now()
      where name = $1
      `,
      [n, ts],
    );
  }

  async listAllocationsSince(tsIso: string, limit: number) {
    const ts = safeStr(tsIso, 64);
    const lim = clampInt(limit, 1, 5000);

    const r = await this.db.query<{
      id: string;
      vendor_id: string;
      customer_id: string;
      order_id: string;
      loan_id: string;
      currency: string;
      amount_cents: number;
      principal_cents: number;
      vendor_earned_cents: number;
      platform_fee_cents: number;
      is_held: boolean;
      product_id: string | null;
      created_at: string;
    }>(
      `
      select
        id::text as id,
        vendor_id::text as vendor_id,
        customer_id::text as customer_id,
        order_id,
        loan_id::text as loan_id,
        currency,
        amount_cents,
        principal_cents,
        vendor_earned_cents,
        platform_fee_cents,
        is_held,
        product_id,
        created_at::timestamptz as created_at
      from bnpl.allocation
      where created_at > $1::timestamptz
      order by created_at asc
      limit $2
      `,
      [ts, lim],
    );
    return r.rows;
  }

  async upsertVendorBenefitDaily(row: {
    vendorId: string;
    day: string; // YYYY-MM-DD
    amountCents: number;
    principalCents: number;
    vendorEarnedCents: number;
    platformFeeCents: number;
    allocationsCount: number;
    distinctCustomers: number;
    distinctOrders: number;
    heldVendorEarnedCents: number;
  }) {
    await this.db.query(
      `
      insert into bnpl.vendor_benefit_daily(
        vendor_id, day,
        amount_cents, principal_cents, vendor_earned_cents, platform_fee_cents,
        allocations_count, distinct_customers, distinct_orders,
        held_vendor_earned_cents
      )
      values ($1::uuid, $2::date, $3, $4, $5, $6, $7, $8, $9, $10)
      on conflict (vendor_id, day) do update set
        amount_cents = bnpl.vendor_benefit_daily.amount_cents + excluded.amount_cents,
        principal_cents = bnpl.vendor_benefit_daily.principal_cents + excluded.principal_cents,
        vendor_earned_cents = bnpl.vendor_benefit_daily.vendor_earned_cents + excluded.vendor_earned_cents,
        platform_fee_cents = bnpl.vendor_benefit_daily.platform_fee_cents + excluded.platform_fee_cents,
        allocations_count = bnpl.vendor_benefit_daily.allocations_count + excluded.allocations_count,
        distinct_customers = greatest(bnpl.vendor_benefit_daily.distinct_customers, excluded.distinct_customers),
        distinct_orders = greatest(bnpl.vendor_benefit_daily.distinct_orders, excluded.distinct_orders),
        held_vendor_earned_cents = bnpl.vendor_benefit_daily.held_vendor_earned_cents + excluded.held_vendor_earned_cents
      `,
      [
        row.vendorId,
        row.day,
        row.amountCents,
        row.principalCents,
        row.vendorEarnedCents,
        row.platformFeeCents,
        row.allocationsCount,
        row.distinctCustomers,
        row.distinctOrders,
        row.heldVendorEarnedCents,
      ],
    );
  }

  // ============================================================
  // ✅ Allocation insert (idempotent) — FIXED for product_id
  // ============================================================

  async insertAllocationOnce(
    audit: AuditCtx | undefined,
    input: {
      paymentId: string;
      loanId: string;
      installmentId: string | null;
      orderId: string;
      vendorId: string;
      customerId: string;
      currency: string;
      kind: "installment" | "late_fee" | "extra";
      amountCents: number;
      principalCents: number;
      vendorEarnedCents: number;
      platformFeeCents: number;
      externalKey: string;
      productId?: string | null; // ✅ NEW
    },
  ): Promise<{ inserted: boolean; id: string | null }> {
    const externalKey = safeStr(input.externalKey, 200);
    if (!externalKey) throw new BadRequestException("externalKey required");

    const orderId = safeStr(input.orderId, 140);
    if (!orderId) throw new BadRequestException("orderId required");

    return this.withAuditTx(audit, async (c) => {
      const hold = await c.query<{ hold: boolean }>(
        `
        select exists(
          select 1 from bnpl.dispute
          where order_id = $1
            and vendor_id = $2::uuid
            and hold_settlement = true
            and status in ('open','under_review')
        ) as hold
        `,
        [orderId, input.vendorId],
      );

      const isHeld = !!hold.rows[0]?.hold;

      const r = await c.query<{ id: string }>(
        `
        insert into bnpl.allocation (
          payment_id, loan_id, installment_id,
          order_id, vendor_id, customer_id,
          currency,
          amount_cents, principal_cents, vendor_earned_cents, platform_fee_cents,
          kind,
          is_held, hold_reason,
          external_key,
          product_id
        )
        values (
          $1::uuid, $2::uuid, $3::uuid,
          $4, $5::uuid, $6::uuid,
          $7::char(3),
          $8::bigint, $9::bigint, $10::bigint, $11::bigint,
          $12,
          $13, case when $13 then 'dispute_hold' else null end,
          $14,
          $15
        )
        on conflict (external_key) do nothing
        returning id::text as id
        `,
        [
          input.paymentId,
          input.loanId,
          input.installmentId,
          orderId,
          input.vendorId,
          input.customerId,
          upper3(input.currency),
          input.amountCents,
          input.principalCents,
          input.vendorEarnedCents,
          input.platformFeeCents,
          safeStr(input.kind, 20),
          isHeld,
          externalKey,
          input.productId ? safeStr(input.productId, 160) : null,
        ],
      );

      return { inserted: r.rowCount === 1, id: r.rows[0]?.id ?? null };
    });
  }

  async upsertVendorBenefitProductDaily(row: {
    vendorId: string;
    productId: string;
    day: string;
    amountCents: number;
    vendorEarnedCents: number;
    allocationsCount: number;
    distinctCustomers: number;
    heldVendorEarnedCents: number;
  }) {
    await this.db.query(
      `
      insert into bnpl.vendor_benefit_product_daily(
        vendor_id, product_id, day,
        amount_cents, vendor_earned_cents, allocations_count, distinct_customers, held_vendor_earned_cents
      )
      values ($1::uuid, $2, $3::date, $4, $5, $6, $7, $8)
      on conflict (vendor_id, product_id, day) do update set
        amount_cents = bnpl.vendor_benefit_product_daily.amount_cents + excluded.amount_cents,
        vendor_earned_cents = bnpl.vendor_benefit_product_daily.vendor_earned_cents + excluded.vendor_earned_cents,
        allocations_count = bnpl.vendor_benefit_product_daily.allocations_count + excluded.allocations_count,
        distinct_customers = greatest(bnpl.vendor_benefit_product_daily.distinct_customers, excluded.distinct_customers),
        held_vendor_earned_cents = bnpl.vendor_benefit_product_daily.held_vendor_earned_cents + excluded.held_vendor_earned_cents
      `,
      [
        row.vendorId,
        safeStr(row.productId, 160),
        row.day,
        row.amountCents,
        row.vendorEarnedCents,
        row.allocationsCount,
        row.distinctCustomers,
        row.heldVendorEarnedCents,
      ],
    );
  }

  async upsertVendorBenefitCustomerDaily(row: {
    vendorId: string;
    customerId: string;
    day: string;
    amountCents: number;
    vendorEarnedCents: number;
    allocationsCount: number;
    distinctOrders: number;
    heldVendorEarnedCents: number;
  }) {
    await this.db.query(
      `
      insert into bnpl.vendor_benefit_customer_daily(
        vendor_id, customer_id, day,
        amount_cents, vendor_earned_cents, allocations_count, distinct_orders, held_vendor_earned_cents
      )
      values ($1::uuid, $2::uuid, $3::date, $4, $5, $6, $7, $8)
      on conflict (vendor_id, customer_id, day) do update set
        amount_cents = bnpl.vendor_benefit_customer_daily.amount_cents + excluded.amount_cents,
        vendor_earned_cents = bnpl.vendor_benefit_customer_daily.vendor_earned_cents + excluded.vendor_earned_cents,
        allocations_count = bnpl.vendor_benefit_customer_daily.allocations_count + excluded.allocations_count,
        distinct_orders = greatest(bnpl.vendor_benefit_customer_daily.distinct_orders, excluded.distinct_orders),
        held_vendor_earned_cents = bnpl.vendor_benefit_customer_daily.held_vendor_earned_cents + excluded.held_vendor_earned_cents
      `,
      [
        row.vendorId,
        row.customerId,
        row.day,
        row.amountCents,
        row.vendorEarnedCents,
        row.allocationsCount,
        row.distinctOrders,
        row.heldVendorEarnedCents,
      ],
    );
  }
}