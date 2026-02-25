// apps/api/src/health/health.service.ts
import { Injectable } from "@nestjs/common";
import { HealthBnpl } from "./health.bnpl";

@Injectable()
export class HealthService {
  constructor(private readonly bnpl: HealthBnpl) {}

  async status() {
    const out: any = { ok: true };

    // BNPL
    try {
      out.bnpl = await this.bnpl.ping();
    } catch (e) {
      out.ok = false;
      out.bnpl = {
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      };
    }

    return out;
  }
}
