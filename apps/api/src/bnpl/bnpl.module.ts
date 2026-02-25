// apps/api/src/bnpl/bnpl.module.ts
import { Module, forwardRef } from "@nestjs/common";

import { BnplController } from "./bnpl.controller";
import { BnplService } from "./bnpl.service";
import { BnplRepo } from "./bnpl.repo";

import { BnplSettlementService } from "./bnpl.settlement.service";
import { BnplSettlementJobs } from "./bnpl.settlement.jobs";

import { LedgerRepo } from "../ledger/ledger.repo";
import { LedgerRepoAdapter } from "./ledger/ledger.repo.adapter";
import { BNPL_LEDGER_ADAPTER, LedgerHttpAdapter } from "./ledger/ledger.adapter";

import { BnplLedgerForwarderService } from "./bnpl.ledger-forwarder.service";
import { BnplLedgerForwarderJobs } from "./bnpl.ledger-forwarder.jobs";

import { BnplDelinquencyJob } from "./jobs/bnpl-delinquency.job";
import { BnplVendorBenefitsJob } from "./jobs/bnpl-vendor-benefits.job";

import { CommerceOrdersAdapter } from "./adapters/commerce.orders.adapter";

// Webhooks (payments)
import { BnplPaymentsWebhookController } from "./payments/bnpl.payments.webhook.controller";
import { BnplPaymentsWebhookService } from "./payments/bnpl.payments.webhook.service";
import { MockWebhookProvider } from "./provider/mock.webhook.provider";
import { BNPL_WEBHOOK_PROVIDER } from "./provider/bnpl.provider.tokens";

// If BNPL needs vendor-side services, import module (NOT providers)
import { BnplVendorModule } from "../vendor/bnpl/bnpl.vendor.module";
import { BnplSettlementOutboxJob } from "./jobs/bnpl-settlement-outbox.job";
  



@Module({
  imports: [
    // forwardRef is safe if vendor module also imports BNPL somewhere
    forwardRef(() => BnplVendorModule),
  ],
  controllers: [
    BnplController,
    BnplPaymentsWebhookController,
  ],
  providers: [
    // -----------------------------
    // Core
    // -----------------------------
    BnplRepo,
    CommerceOrdersAdapter,
    BnplService,
    BnplSettlementOutboxJob,

    // -----------------------------
    // Settlement
    // -----------------------------
    BnplSettlementService,
    BnplSettlementJobs,

    // -----------------------------
    // Ledger + Forwarder
    // -----------------------------
    LedgerRepo,
    LedgerRepoAdapter,

    { provide: BNPL_LEDGER_ADAPTER, useClass: LedgerHttpAdapter },
    LedgerHttpAdapter,

    BnplLedgerForwarderService,
    BnplLedgerForwarderJobs,

    // -----------------------------
    // Jobs
    // -----------------------------
    BnplDelinquencyJob,
    BnplVendorBenefitsJob,

    // -----------------------------
    // Webhook pipeline
    // -----------------------------
    BnplPaymentsWebhookService,

    // ✅ This is the important part:
    // Provide a REAL token that webhook service injects.
    { provide: BNPL_WEBHOOK_PROVIDER, useClass: MockWebhookProvider },

    // Optional alias for readability (only if some code injects "BnplWebhookProvider")
    { provide: "BnplWebhookProvider", useExisting: BNPL_WEBHOOK_PROVIDER },
  ],
  exports: [
    BnplService,
    BnplRepo,

    BnplSettlementJobs,
    BnplLedgerForwarderJobs,

    BNPL_LEDGER_ADAPTER,

    // Export webhook service/token only if another module needs them
    BnplPaymentsWebhookService,
    BNPL_WEBHOOK_PROVIDER,
  ],
})
export class BnplModule {}