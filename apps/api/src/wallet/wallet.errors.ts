// apps/api/src/wallet/wallet.errors.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";

export function mapPgError(e: any): never {
  const code = String(e?.code || "");
  const msg = String(e?.message || "Database error");

  // Common Postgres error codes
  // https://www.postgresql.org/docs/current/errcodes-appendix.html
  if (code === "23505") throw new ConflictException("Duplicate / idempotent conflict");
  if (code === "23514") throw new BadRequestException(msg);
  if (code === "22023" || code === "22P02") throw new BadRequestException(msg);
  if (code === "42501") throw new ForbiddenException(msg);
  if (code === "02000") throw new NotFoundException(msg);

  throw new BadRequestException(msg);
}
