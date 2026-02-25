import { Injectable, BadRequestException } from "@nestjs/common";
import { VendorKycAdminRepo } from "./vendor-kyc.admin.repo";
import type { KycStatus } from "./vendor-kyc.types";

@Injectable()
export class VendorKycAdminService {
  constructor(private readonly repo: VendorKycAdminRepo) {}

  async list(args: { status?: KycStatus; limit: number; cursor?: string }) {
    return this.repo.list(args);
  }

  async getOne(id: string) {
    if (!id || id.length < 10) throw new BadRequestException("BAD_ID");
    return this.repo.getById(id);
  }

  async approve(args: { kycId: string; actorAdminId: string; note?: string }) {
    return this.repo.decide({
      kycId: args.kycId,
      actorAdminId: args.actorAdminId,
      decision: "approve",
      note: args.note?.trim() ? args.note.trim() : null,
    });
  }

  async reject(args: { kycId: string; actorAdminId: string; note: string }) {
    const note = (args.note ?? "").trim();
    if (note.length < 2) throw new BadRequestException("REJECT_NOTE_REQUIRED");
    return this.repo.decide({
      kycId: args.kycId,
      actorAdminId: args.actorAdminId,
      decision: "reject",
      note,
    });
  }
}
