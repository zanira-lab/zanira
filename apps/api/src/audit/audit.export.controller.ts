import { Controller, Get, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { Roles } from "../security/decorators/roles.decorator";
import { RequirePermissions } from "../security/decorators/permissions.decorator";
import { PERM } from "../security/rbac/permissions";
import { AuditExportService } from "./audit.export.service";

function clamp(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

@Controller("admin/audit/export")
@Roles("admin")
export class AuditExportController {
  constructor(private readonly exp: AuditExportService) {}

  /**
   * Streams NDJSON audit export.
   * GET /admin/audit/export/ndjson?limit=1000&q=auth.&meta=0
   */
  @Get("ndjson")
  @RequirePermissions(PERM.AUDIT_EXPORT)
  async ndjson(
    @Res() res: Response,
    @Query("limit") limit?: string,
    @Query("q") q?: string,
    @Query("meta") meta?: string,
  ) {
    const n = clamp(Number(limit ?? 1000), 1, 5000);
    const includeMeta = meta === "1" || meta === "true";

    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="audit.ndjson"`);
    res.setHeader("X-Content-Type-Options", "nosniff");

    for await (const chunk of this.exp.exportNdjson({ limit: n, q: q ?? null, includeMeta })) {
      if (!res.write(chunk)) {
        await new Promise<void>((resolve) => res.once("drain", resolve));
      }
    }

    res.end();
  }
}
