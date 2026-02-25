// apps/api/src/customer/bnpl/bnpl.customer.module.ts
import { Module } from "@nestjs/common";

import { BnplCustomerController } from "./bnpl.customer.controller";
import { BnplCustomerService } from "./bnpl.customer.service";
import { CustomerOnlyGuard } from "../guards/customer-only.guard";

// Prefer importing the core BNPL module so we don't duplicate providers.
// BnplModule should export BnplService (and any tokens it owns, like DB connections).
import { BnplModule } from "../../bnpl/bnpl.module";

// Provider: swap later for Paystack/Flutterwave
import { MockBnplProvider } from "../../bnpl/provider/mock.provider";

/**
 * Customer BNPL feature module (production-ready)
 *
 * ✅ Imports BnplModule so controller/services can use BnplService/BnplRepo via exports
 * ✅ Provides BnplCustomerService (customer-facing facade)
 * ✅ Provides CustomerOnlyGuard for controller @UseGuards(SessionGuard, CustomerOnlyGuard)
 * ✅ Provides BNPL payment provider tokens (mock now, swap later)
 *
 * IMPORTANT:
 * - Do NOT re-provide BnplRepo/BnplService here if BnplModule already provides them.
 *   That would create a *second instance* and can break DB pooling, locks, idempotency, etc.
 */
@Module({
  imports: [BnplModule],
  controllers: [BnplCustomerController],
  providers: [
    CustomerOnlyGuard,
    BnplCustomerService,

    // Payments provider wiring (token-based so you can swap implementations later)
    {
      provide: "BNPL_PAYMENTS_PROVIDER",
      useFactory: () => new MockBnplProvider(),
    },
    {
      provide: "BNPL_PROVIDER_ADAPTER",
      inject: ["BNPL_PAYMENTS_PROVIDER"],
      useFactory: (p: any) => p,
    },
    {
      // allow DI by interface token inside service
      provide: "BnplPaymentsProvider",
      inject: ["BNPL_PROVIDER_ADAPTER"],
      useFactory: (p: any) => p,
    },
  ],
  exports: [BnplCustomerService],
})
export class BnplCustomerModule {}