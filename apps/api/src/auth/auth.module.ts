// apps/api/src/auth/auth.module.ts
import { Module } from "@nestjs/common";

import { AuthController } from "./auth.controller";
import { SignupController } from "./signup.controller";
import { AdminRegisterController } from "./admin-register.controller";

import { AuthService } from "./auth.service";
import { IamRepo } from "./iam.repo";
import { OtpService } from "./otp.service";
import { MfaService } from "./mfa.service";

import { CsrfService } from "../security/csrf/csrf.service";
import { SessionService } from "../security/session/session.service";

import { StorageService } from "./storage.service";
import { LocalStorageService } from "./storage.local.service";

import { AdminRegisterService } from "./admin-register.service";
import { DbModule } from "../db/db.module";

// ✅ IMPORTANT: correct path
import { VendorKycRepo } from "../vendor-kyc/vendor-kyc.repo";

import { MfaEnrollController } from "./mfa.enroll.controller";
import { MfaEnrollService } from "./mfa.enroll.service";
import { VerifyLinkController } from "./verify-link.controller";
import { VerifyLinkService } from "./verify-link.service";
import { KmsModule } from "./kms/kms.module";

@Module({
  imports: [
      KmsModule,// ✅ modules belong here
    DbModule,
  ],
  controllers: [AuthController, SignupController, AdminRegisterController,  MfaEnrollController, VerifyLinkController,],
  providers: [
    AuthService,
    IamRepo,
    VendorKycRepo,
    OtpService,
    MfaService,
    MfaEnrollService,
    VerifyLinkService,

    // If you use these services directly here, keep them.
    // (Otherwise prefer importing their modules, but we won't break your current structure.)
    CsrfService,
    SessionService,

    { provide: StorageService, useClass: LocalStorageService },

    AdminRegisterService,
  ],
  exports: [
    // ✅ export what SecurityModule/StepUpModule guards/services need
    AuthService,
    IamRepo,
    VendorKycRepo,
    MfaService,
  ],
})
export class AuthModule {}
