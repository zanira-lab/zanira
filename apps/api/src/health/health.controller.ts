// apps/api/src/health/health.controller.ts
import { Controller, Get } from "@nestjs/common";
import { HealthService } from "./health.service";

@Controller("health")
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  async getHealth() {
    return this.health.status();
  }
}
