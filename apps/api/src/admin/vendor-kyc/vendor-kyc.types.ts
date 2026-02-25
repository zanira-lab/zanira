export type KycStatus = "pending" | "approved" | "rejected";

export type VendorKycRow = {
  id: string;
  user_id: string;

  id_card_number: string;
  first_name: string;
  last_name: string;
  date_of_birth: string; // YYYY-MM-DD

  id_card_object_key: string;

  status: KycStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;

  created_at: string;
};
