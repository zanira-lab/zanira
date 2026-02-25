import { Module } from "@nestjs/common";
import { AbacGuard } from "./abac.guard";

@Module({
  providers: [AbacGuard],
  exports: [AbacGuard],
})
export class AbacModule {}
