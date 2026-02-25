import { normIdNumber, normName } from "./vendor-kyc.normalize";

function scoreName(a: string, b: string) {
  const A = normName(a);
  const B = normName(b);
  if (!A || !B) return 0;
  if (A === B) return 100;
  // simple partial overlap score (fast + deterministic)
  const aParts = new Set(A.split(" "));
  const bParts = new Set(B.split(" "));
  let hit = 0;
  for (const p of aParts) if (bParts.has(p)) hit++;
  return Math.round((hit / Math.max(1, Math.max(aParts.size, bParts.size))) * 90);
}

export function computeMatch(input: {
  firstName: string;
  lastName: string;
  dob: string; // YYYY-MM-DD
  idCardNumber: string;
  extracted?: {
    firstName?: string | null;
    lastName?: string | null;
    dob?: string | null;
    idCardNumber?: string | null;
  };
}) {
  const ex = input.extracted ?? {};
  const idOk =
    ex.idCardNumber != null &&
    normIdNumber(ex.idCardNumber) !== "" &&
    normIdNumber(ex.idCardNumber) === normIdNumber(input.idCardNumber);

  const dobOk = ex.dob != null && ex.dob === input.dob;

  const fnScore = ex.firstName ? scoreName(input.firstName, ex.firstName) : 0;
  const lnScore = ex.lastName ? scoreName(input.lastName, ex.lastName) : 0;

  const score = Math.round(
    (idOk ? 50 : 0) +
      (dobOk ? 30 : 0) +
      Math.min(10, Math.round(fnScore / 10)) +
      Math.min(10, Math.round(lnScore / 10)),
  ); // total 0..100

  // strict: id + dob must match, names should be reasonable
  const ok = idOk && dobOk && fnScore >= 60 && lnScore >= 60;

  return { ok, score, details: { idOk, dobOk, fnScore, lnScore } };
}
