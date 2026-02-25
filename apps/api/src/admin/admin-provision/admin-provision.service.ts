// apps/api/src/admin/admin-provision/admin-provision.service.ts
import { BadRequestException, Injectable } from "@nestjs/common";
import crypto from "crypto";
import { AdminProvisionRepo } from "./admin-provision.repo";

function normName(s: string) {
  const v = String(s ?? "").trim().replace(/\s+/g, " ");
  if (!v) return "";
  // keep letters, spaces, hyphen, apostrophe (basic)
  return v.replace(/[^a-zA-ZÀ-ÿ' -]/g, "").trim();
}

function slug(s: string) {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 48);
}

@Injectable()
export class AdminProvisionService {
  constructor(private readonly repo: AdminProvisionRepo) {}

  // Business email generator (deterministic-ish + collision safe)
  buildBusinessEmail(firstName: string, lastName: string, domain: string) {
    const f = slug(firstName);
    const l = slug(lastName);
    const base = [f, l].filter(Boolean).join(".");
    if (!base) throw new BadRequestException("BAD_NAME");

    // short random suffix prevents collisions + enumeration
    const suffix = crypto.randomBytes(2).toString("hex"); // 4 chars
    return `${base}.${suffix}@${domain}`.toLowerCase();
  }

  async list(args: { status?: "pending" | "approved" | "rejected"; limit: number; cursor?: string }) {
    return this.repo.list(args);
  }

  async getOne(id: string) {
    if (!id || id.length < 10) throw new BadRequestException("BAD_ID");
    return this.repo.getById(id);
  }

  async createRequest(args: { firstName: string; lastName: string; createdBy: string; businessDomain: string }) {
    const firstName = normName(args.firstName);
    const lastName = normName(args.lastName);
    if (!firstName || !lastName) throw new BadRequestException("BAD_NAME");

    const requestId = crypto.randomUUID();
    const email = this.buildBusinessEmail(firstName, lastName, args.businessDomain);

    const row = await this.repo.createPending({
      id: requestId,
      firstName,
      lastName,
      businessEmail: email,
      createdBy: args.createdBy,
    });

    return { requestId, businessEmail: email, row };
  }

  async approve(args: { requestId: string; actorAdminId: string; note?: string }) {
    const note = args.note?.trim() ? args.note.trim() : null;
    return this.repo.decide({
      requestId: args.requestId,
      actorAdminId: args.actorAdminId,
      decision: "approve",
      note,
    });
  }

  async reject(args: { requestId: string; actorAdminId: string; note: string }) {
    const note = String(args.note ?? "").trim();
    if (note.length < 2) throw new BadRequestException("REJECT_NOTE_REQUIRED");
    return this.repo.decide({
      requestId: args.requestId,
      actorAdminId: args.actorAdminId,
      decision: "reject",
      note,
    });
  }
}
