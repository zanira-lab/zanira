// apps/api/src/vendor/bnpl/bnpl.vendor.module.ts
import { Module, forwardRef } from "@nestjs/common";

import { VendorBnplController } from "./vendor.bnpl.controller";
import { VendorOnlyGuard } from "../guards/vendor-only.guard";

// ✅ Correct path from apps/api/src/vendor/bnpl -> apps/api/src/bnpl
import { BnplModule } from "../../bnpl/bnpl.module";

@Module({
  // forwardRef protects you if later you create a circular link
  imports: [forwardRef(() => BnplModule)],
  controllers: [VendorBnplController],
  providers: [VendorOnlyGuard],
})
export class BnplVendorModule {}