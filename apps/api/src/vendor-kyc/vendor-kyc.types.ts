// apps/api/src/vendor-kyc/vendor-kyc.types.ts

// Matches DB constraint on app.vendor_kyc_requests.status:
// CHECK (status = ANY (ARRAY['draft','submitted','approved','rejected']))
export type KycRequestStatus =
  | "draft"
  | "submitted"
  | "approved"
  | "rejected";

// Operational doc pipeline states (added by SQL patch)
export type KycDocumentStatus =
  | "uploaded"
  | "scanning"
  | "clean"
  | "infected"
  | "rejected";

// Matches DB constraint on app.vendor_kyc_documents.doc_type.
// Your DB shows: id_front, id_back, selfie, business_license, proof_of_address
export type KycDocType =
  | "id_front"
  | "id_back"
  | "selfie"
  | "business_license"
  | "proof_of_address";

// vendor_kyc_requests row shape
export type VendorKycRequestRow = {
  id: string;
  vendor_id: string;
  status: KycRequestStatus;

  submitted_at: string | null;
  reviewed_at: string | null;
  reviewer_id: string | null;
  rejection_reason: string | null;

  created_at: string;
  updated_at: string;
};

// vendor_kyc_documents row shape aligned to your DB:
// storage_key, file_name, mime_type, size_bytes (+ operational columns)
export type VendorKycDocumentRow = {
  id: string;
  kyc_request_id: string;
  vendor_id: string;

  doc_type: KycDocType;

  storage_key: string;      // object storage key
  file_name: string | null; // original filename (nullable in your DB)
  mime_type: string | null; // nullable in your DB right now
  size_bytes: number | null; // nullable in your DB right now

  // Operational columns (added by patch)
  status: KycDocumentStatus;
  sha256: string | null;
  av_engine: string | null;
  av_result: string | null;

  created_at: string;
  updated_at: string;
};