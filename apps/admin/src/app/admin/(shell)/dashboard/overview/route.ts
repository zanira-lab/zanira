// apps/admin/src/app/api/admin/dashboard/overview/route.ts
import { NextResponse } from "next/server";

export async function GET() {
  // ✅ Stub data — replace later with real backend call
  const now = new Date().toISOString();

  return NextResponse.json({
    updatedAt: now,

    kpis: {
      gmv30dCents: 125000000,
      orders30d: 842,
      refunds30dCents: 4200000,

      activeVendors: 128,
      activeCustomers: 9421,

      walletFloatCents: 88000000,
      ledgerHealth: "ok",

      bnplOutstandingCents: 56000000,
      bnplAtRiskCents: 7400000,

      kycPending: 6,
      disputesOpen: 14,
    },

    queues: {
      ordersNeedsReview: 9,
      payoutsPending: 5,
      bnplOverdueInstallments: 18,
      failedWebhooks: 1,
      failedJobs: 0,
      fraudAlerts: 3,
    },

    alerts: [
      {
        id: "a1",
        tone: "warn",
        title: "BNPL overdue rising",
        detail: "Overdue installments above threshold",
        href: "/admin/dashboard/bnpl/operations",
      },
      {
        id: "a2",
        tone: "danger",
        title: "Vendor KYC backlog",
        detail: "More than 5 pending",
        href: "/admin/dashboard/vendor-kyc",
      },
    ],

    activity: [
      {
        id: "e1",
        at: now,
        actor: "admin:root",
        action: "bnpl.plan.updated",
        target: "PLAN_3M",
        href: "/admin/dashboard/bnpl/settings",
      },
      {
        id: "e2",
        at: now,
        actor: "system",
        action: "settlement.batch.completed",
        target: "batch_8821",
        href: "/admin/dashboard/payouts",
      },
    ],

    system: {
      outboxPending: 3,
      outboxFailed: 0,
      jobsRunning: 4,
      lastDeployAt: now,
    },
  });
}
