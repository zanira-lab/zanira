// apps/api/src/auth/admin-invite/admin-invite.module.ts
import { Module } from "@nestjs/common";
import { AdminInviteController } from "./admin-invite.controller";
import { AdminInviteService } from "./admin-invite.service";
import { AdminInviteRepo } from "./admin-invite.repo";

@Module({
  controllers: [AdminInviteController],
  providers: [AdminInviteService, AdminInviteRepo],
})
export class AdminInviteModule {}
