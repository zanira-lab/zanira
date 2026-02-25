// apps/api/src/vendor-kyc/vendor-kyc.repo.ts
import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import crypto from "crypto";

import { DB_VENDOROPS } from "../db/db.tokens";
import type {
  VendorKycRequestRow,
  VendorKycDocumentRow,
  KycRequestStatus,
  KycDocumentStatus,
  KycDocType,
} from "./vendor-kyc.types";

/**
 * VendorKycRepo
 * -------------
 * Production-grade repo aligned to the current DB schema:
 * - vendor_kyc_requests.status: draft|submitted|approved|rejected
 * - vendor_kyc_documents columns: storage_key, file_name, mime_type, size_bytes (+ operational cols if patched)
 *
 * ALSO provides backward-compatible methods used elsewhere in codebase:
 * - upsertPending({ userId })
 * - getLatestForUser(userId)
 */
@Injectable()
export class VendorKycRepo {
  constructor(@Inject(DB_VENDOROPS) private readonly db: Pool) {}

  // ------------------------------------------------------------
  // Vendor lookup (owner_user_id -> vendor)
  // ------------------------------------------------------------

  async requireVendorIdByOwnerUserId(ownerUserId: string) {
    const r = await this.db.query<{ id: string; status: string }>(
      `SELECT id, status FROM app.vendors WHERE owner_user_id=$1 LIMIT 1`,
      [ownerUserId],
    );
    const row = r.rows[0];
    return row ? { vendorId: row.id, vendorStatus: row.status } : null;
  }

  // ------------------------------------------------------------
  // Backward-compatible methods (used by auth/gates)
  // ------------------------------------------------------------

  /**
   * Ensures a "pending" KYC exists for a user (draft/submitted).
   * Returns the request row or null if vendor doesn't exist.
   */
   async upsertPending(
    input: { userId: string } & Record<string, unknown>,
  ): Promise<VendorKycRequestRow | null> {
    const userId = String(input.userId ?? "").trim();
    if (!userId) return null;

    const v = await this.requireVendorIdByOwnerUserId(userId);
    if (!v) return null;

    return this.getOrCreateOpenRequest(v.vendorId);
  }

  /**
   * Returns the latest KYC request row for a userId (via vendor owner).
   */
  async getLatestForUser(userId: string): Promise<VendorKycRequestRow | null> {
    const v = await this.requireVendorIdByOwnerUserId(userId);
    if (!v) return null;

    const r = await this.db.query<VendorKycRequestRow>(
      `
      SELECT *
      FROM app.vendor_kyc_requests
      WHERE vendor_id=$1
      ORDER BY created_at DESC
      LIMIT 1
      `,
      [v.vendorId],
    );

    return r.rows[0] ?? null;
  }

  // ------------------------------------------------------------
  // Requests
  // ------------------------------------------------------------

  /**
   * Returns an open request if exists (draft/submitted), else creates a draft.
   * Fail-closed: never reopens approved/rejected rows.
   */
  async getOrCreateOpenRequest(vendorId: string): Promise<VendorKycRequestRow> {
    const r1 = await this.db.query<VendorKycRequestRow>(
      `
      SELECT *
      FROM app.vendor_kyc_requests
      WHERE vendor_id = $1 AND status IN ('draft','submitted')
      ORDER BY created_at DESC
      LIMIT 1
      `,
      [vendorId],
    );
    if (r1.rows[0]) return r1.rows[0];

    const id = crypto.randomUUID();
    const r2 = await this.db.query<VendorKycRequestRow>(
      `
      INSERT INTO app.vendor_kyc_requests (id, vendor_id, status)
      VALUES ($1, $2, 'draft')
      RETURNING *
      `,
      [id, vendorId],
    );
    return r2.rows[0];
  }

  /**
   * Move draft -> submitted (idempotent for already-submitted).
   * Never changes approved/rejected.
   */
  async transitionRequestToSubmitted(kycRequestId: string): Promise<VendorKycRequestRow | null> {
    const r = await this.db.query<VendorKycRequestRow>(
      `
      UPDATE app.vendor_kyc_requests
      SET
        status='submitted',
        submitted_at=COALESCE(submitted_at, now()),
        updated_at=now()
      WHERE id=$1 AND status IN ('draft','submitted')
      RETURNING *
      `,
      [kycRequestId],
    );
    return r.rows[0] ?? null;
  }

  /**
   * Admin review: submitted -> approved/rejected only.
   * (No "under_review" in your DB schema.)
   */
  async adminReview(input: {
    kycRequestId: string;
    reviewerId: string;
    decision: "approve" | "reject";
    rejectionReason: string | null;
  }): Promise<VendorKycRequestRow | null> {
    const status: KycRequestStatus = input.decision === "approve" ? "approved" : "rejected";

    const r = await this.db.query<VendorKycRequestRow>(
      `
      UPDATE app.vendor_kyc_requests
      SET
        status=$2,
        reviewed_at=now(),
        reviewer_id=$3,
        rejection_reason = CASE WHEN $2='rejected' THEN $4 ELSE NULL END,
        updated_at=now()
      WHERE id=$1 AND status='submitted'
      RETURNING *
      `,
      [input.kycRequestId, status, input.reviewerId, input.rejectionReason],
    );

    return r.rows[0] ?? null;
  }

  async adminListRequests(q: { status?: KycRequestStatus; limit: number; offset: number }) {
    if (q.status) {
      const r = await this.db.query<VendorKycRequestRow>(
        `
        SELECT *
        FROM app.vendor_kyc_requests
        WHERE status=$1
        ORDER BY created_at DESC
        LIMIT $2 OFFSET $3
        `,
        [q.status, q.limit, q.offset],
      );
      return r.rows;
    }

    const r = await this.db.query<VendorKycRequestRow>(
      `
      SELECT *
      FROM app.vendor_kyc_requests
      ORDER BY created_at DESC
      LIMIT $1 OFFSET $2
      `,
      [q.limit, q.offset],
    );
    return r.rows;
  }

  async adminGetRequest(id: string): Promise<VendorKycRequestRow | null> {
    const r = await this.db.query<VendorKycRequestRow>(
      `SELECT * FROM app.vendor_kyc_requests WHERE id=$1 LIMIT 1`,
      [id],
    );
    return r.rows[0] ?? null;
  }

  // ------------------------------------------------------------
  // Documents (aligned to current DB schema)
  // ------------------------------------------------------------

  /**
   * Insert a document row aligned to your columns:
   * - storage_key, file_name, mime_type, size_bytes
   *
   * If you applied the operational patch, status/sha256/av_engine/av_result will also be used.
   * If not applied yet, remove those fields from INSERT (or apply patch).
   */
  async insertDocument(input: {
    vendorId: string;
    kycRequestId: string;
    docType: KycDocType;
    storageKey: string;
    fileName: string | null;
    mimeType: string;
    sizeBytes: number;
    sha256?: string | null;
  }): Promise<VendorKycDocumentRow> {
    const id = crypto.randomUUID();

    // NOTE:
    // - If you have NOT applied the operational patch yet, you must remove:
    //   sha256/status columns from this insert.
    const r = await this.db.query<VendorKycDocumentRow>(
      `
      INSERT INTO app.vendor_kyc_documents
        (id, vendor_id, kyc_request_id, doc_type, storage_key, file_name, mime_type, size_bytes, sha256, status)
      VALUES
        ($1,$2,$3,$4,$5,$6,$7,$8,$9,'uploaded')
      RETURNING *
      `,
      [
        id,
        input.vendorId,
        input.kycRequestId,
        input.docType,
        input.storageKey,
        input.fileName,
        input.mimeType,
        input.sizeBytes,
        input.sha256 ?? null,
      ],
    );

    return r.rows[0];
  }

  async setDocumentStatus(input: {
    docId: string;
    status: KycDocumentStatus;
    avEngine?: string | null;
    avResult?: string | null;
  }): Promise<VendorKycDocumentRow | null> {
    const r = await this.db.query<VendorKycDocumentRow>(
      `
      UPDATE app.vendor_kyc_documents
      SET status=$2, av_engine=$3, av_result=$4
      WHERE id=$1
      RETURNING *
      `,
      [input.docId, input.status, input.avEngine ?? null, input.avResult ?? null],
    );
    return r.rows[0] ?? null;
  }

  async getDocument(docId: string): Promise<VendorKycDocumentRow | null> {
    const r = await this.db.query<VendorKycDocumentRow>(
      `SELECT * FROM app.vendor_kyc_documents WHERE id=$1 LIMIT 1`,
      [docId],
    );
    return r.rows[0] ?? null;
  }

  async listDocuments(kycRequestId: string): Promise<VendorKycDocumentRow[]> {
    const r = await this.db.query<VendorKycDocumentRow>(
      `
      SELECT *
      FROM app.vendor_kyc_documents
      WHERE kyc_request_id=$1
      ORDER BY created_at ASC
      `,
      [kycRequestId],
    );
    return r.rows;
  }

  // ------------------------------------------------------------
  // Vendor status update
  // ------------------------------------------------------------

  async setVendorActiveByVendorId(vendorId: string) {
    await this.db.query(
      `
      UPDATE app.vendors
      SET status = CASE WHEN status='pending' THEN 'active' ELSE status END,
          updated_at = now()
      WHERE id=$1
      `,
      [vendorId],
    );
  }
}