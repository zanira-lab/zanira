// apps/api/src/admin/admin-provision/admin-provision.types.ts
export type AdminRequestStatus = "pending" | "approved" | "rejected";

export type AdminRequestRow = {
  id: string;
  first_name: string;
  last_name: string;
  business_email: string;

  status: AdminRequestStatus;

  created_by: string; // super admin userId
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;

  created_at: string;
};
