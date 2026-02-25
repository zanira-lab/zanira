import { BadRequestException } from "@nestjs/common";

export function requireStr(x: unknown, max = 500): string {
  const s = String(x ?? "").trim();
  if (!s) throw new BadRequestException("BAD_INPUT");
  if (s.length > max) throw new BadRequestException("BAD_INPUT");
  return s;
}

export function optionalStr(x: unknown, max = 500): string | null {
  const s = String(x ?? "").trim();
  if (!s) return null;
  if (s.length > max) throw new BadRequestException("BAD_INPUT");
  return s;
}

export function requireEmail(x: unknown): string {
  const s = requireStr(x, 254).toLowerCase();
  if (!s.includes("@")) throw new BadRequestException("BAD_INPUT");
  return s;
}

export function requirePhoneE164(x: unknown): string {
  const s = requireStr(x, 20);
  if (!s.startsWith("+") || s.length < 8) throw new BadRequestException("BAD_INPUT");
  return s;
}
