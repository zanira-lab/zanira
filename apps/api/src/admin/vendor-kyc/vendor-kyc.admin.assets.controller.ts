import { Controller, Get, NotFoundException, Param, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { VendorKycAdminService } from "./vendor-kyc.admin.service";
import { VendorKycStorage } from "../../vendor-kyc/vendor-kyc.storage";
import { SessionGuard } from "../../security/guards/session.guard";
import { PermissionsGuard } from "../../security/guards/permissions.guard";
import { RequirePermissions } from "../../security/decorators/require-permissions.decorator";
import { PERM } from "../../security/rbac/permissions";

@Controller("admin/vendor-kyc")
@UseGuards(SessionGuard, PermissionsGuard)
export class VendorKycAdminAssetsController {
  constructor(
    private readonly svc: VendorKycAdminService,
    private readonly storage: VendorKycStorage,
  ) {}

  /**
   * Securely stream the uploaded ID card for admin review.
   * - No raw filesystem paths exposed
   * - Permission gated
   */
  @Get(":id/id-card")
  @RequirePermissions(PERM.VENDOR_KYC_READ)
  async getIdCard(@Param("id") id: string, @Res() res: Response) {
    const row = await this.svc.getOne(id);
    if (!row) throw new NotFoundException("KYC_NOT_FOUND");

    // object key must exist
    if (!row.id_card_object_key) throw new NotFoundException("ID_CARD_MISSING");

    // stream from storage
    try {
      const { stream, size } = await this.storage.openReadStream(row.id_card_object_key);


      // You can store mime in DB (we added id_card_mime); if not available, infer by extension.
      const mime =
        row.id_card_object_key.endsWith(".png") ? "image/png" :
        row.id_card_object_key.endsWith(".jpg") ? "image/jpeg" :
        row.id_card_object_key.endsWith(".jpeg") ? "image/jpeg" :
        "application/octet-stream";

      res.setHeader("Content-Type", mime);
      res.setHeader("Content-Length", String(size));
      // prevent caching sensitive document
      res.setHeader("Cache-Control", "no-store");

      stream.on("error", () => {
        if (!res.headersSent) res.status(404).json({ ok: false, error: "FILE_NOT_FOUND" });
        else res.end();
      });

      return stream.pipe(res);
    } catch {
      throw new NotFoundException("FILE_NOT_FOUND");
    }
  }
}
