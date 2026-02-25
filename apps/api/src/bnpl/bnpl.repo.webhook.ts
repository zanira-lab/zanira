// apps/api/src/bnpl/bnpl.repo.webhook.ts
import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { PoolClient } from "pg";
import type { AuditCtx } from "./bnpl.repo";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * Extend BnplRepo with webhook-safe helpers.
 * Paste these methods INSIDE your BnplRepo class.
 */
export function bnplRepoWebhookMixins() {
  return {
    async getPaymentByProviderEventIdForUpdateTx(
      this: any,
      c: PoolClient,
      providerEventId: string,
    ): Promise<{
      id: string;
      loanId: string;
      customerId: string;
      currency: string;
      amountCents: number;
      provider: string;
      providerEventId: string;
      providerRef: string | null;
      status: string;
      isAllocated: boolean;
    } | null> {
      const peid = safeStr(providerEventId, 220);
      if (!peid) throw new BadRequestException("providerEventId required");

      const r = await c.query(
        `
        select
          id::text as id,
          loan_id::text as "loanId",
          customer_id::text as "customerId",
          currency::text as currency,
          amount_cents::bigint as "amountCents",
          provider::text as provider,
          provider_event_id::text as "providerEventId",
          provider_ref::text as "providerRef",
          status::text as status,
          is_allocated as "isAllocated"
        from bnpl.payment
        where provider_event_id = $1
        limit 1
        for update
        `,
        [peid],
      );
      return r.rows[0] ?? null;
    },

    async markPaymentCapturedTx(
      this: any,
      c: PoolClient,
      args: {
        paymentId: string;
        providerRef: string | null;
        metaPatch?: any;
      },
    ): Promise<void> {
      const pid = safeStr(args.paymentId, 80);
      if (!pid) throw new BadRequestException("paymentId required");

      await c.query(
        `
        update bnpl.payment
        set
          status = 'captured',
          provider_ref = coalesce($2, provider_ref),
          meta_json = case
            when $3::jsonb is null then meta_json
            else coalesce(meta_json, '{}'::jsonb) || $3::jsonb
          end
        where id = $1::uuid
        `,
        [pid, args.providerRef ? safeStr(args.providerRef, 200) : null, args.metaPatch ? JSON.stringify(args.metaPatch) : null],
      );
    },

    async markPaymentFailedTx(
      this: any,
      c: PoolClient,
      args: {
        paymentId: string;
        providerRef: string | null;
        metaPatch?: any;
      },
    ): Promise<void> {
      const pid = safeStr(args.paymentId, 80);
      if (!pid) throw new BadRequestException("paymentId required");

      await c.query(
        `
        update bnpl.payment
        set
          status = 'failed',
          provider_ref = coalesce($2, provider_ref),
          meta_json = case
            when $3::jsonb is null then meta_json
            else coalesce(meta_json, '{}'::jsonb) || $3::jsonb
          end
        where id = $1::uuid
        `,
        [pid, args.providerRef ? safeStr(args.providerRef, 200) : null, args.metaPatch ? JSON.stringify(args.metaPatch) : null],
      );
    },

    /**
     * Optional: enqueue outbox so settlement/allocation runs immediately.
     * Uses your bnpl.event outbox table (external_key unique).
     */
    async enqueuePaymentCapturedEventTx(
      this: any,
      c: PoolClient,
      args: {
        providerEventId: string;
        paymentId: string;
        loanId: string;
        customerId: string;
        provider: string;
        providerRef: string | null;
      },
    ) {
      const peid = safeStr(args.providerEventId, 220);
      if (!peid) throw new BadRequestException("providerEventId required");

      const externalKey = `bnpl:payment_captured:${peid}`;

      await c.query(
        `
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
          'payment.captured',
          'settlement',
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
          now(),
          0
        )
        on conflict (external_key) do nothing
        `,
        [
          externalKey,
          args.loanId,
          args.paymentId,
          args.customerId,
          safeStr(args.provider, 40),
          args.providerRef ? safeStr(args.providerRef, 200) : null,
          peid,
          JSON.stringify({ providerEventId: peid }),
          JSON.stringify({ source: "webhook" }),
        ],
      );
    },
  };
}