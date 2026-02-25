// apps/api/src/security/security.module.ts
import { Global, Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { DevAuthGuard } from "./guards/dev-auth.guard";  // just for testing
import { RedisModule } from "./redis/redis.module";
import { SessionModule } from "./session/session.module";
import { RequestContextModule } from "./request-context/request-context.module";
import { StepUpModule } from "./step-up/step-up.module";
import { AuthModule } from "../auth/auth.module";
import { AbacModule } from "./abac/abac.module";
import { AbacGuard } from "./abac/abac.guard";

//import { SessionGuard } from "./guards/session.guard";
//import { AccountGatesGuard } from "./account-gates/account-gates.guard";
//import { StepUpGuard } from "./guards/stepup.guard";
//import { PermissionsGuard } from "./guards/permissions.guard";

import { SafeHttpExceptionFilter } from "./filters/http-exception.filter";
import { AuditModule } from "../audit/audit.module";
import { AuditInterceptor } from "../audit/audit.interceptor";



@Global()
@Module({
  imports: [ConfigModule, RedisModule, SessionModule, RequestContextModule, StepUpModule, AuthModule, AuditModule, AbacModule,],

  providers: [
    { provide: APP_FILTER, useClass: SafeHttpExceptionFilter },

  { provide: APP_GUARD, useClass: DevAuthGuard },     // <-- first
  //{ provide: APP_GUARD, useClass: SessionGuard },
  //{ provide: APP_GUARD, useClass: AccountGatesGuard },
  //{ provide: APP_GUARD, useClass: StepUpGuard },
  //{ provide: APP_GUARD, useClass: PermissionsGuard },
  { provide: APP_GUARD, useClass: AuditInterceptor },
  { provide: APP_GUARD, useClass: AbacGuard },
  ],

  exports: [RedisModule, SessionModule, RequestContextModule, StepUpModule, AuthModule, AuditModule,],
})
export class SecurityModule {}
