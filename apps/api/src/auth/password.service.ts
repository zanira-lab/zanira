// src/auth/password.service.ts
import * as argon2 from "argon2";

/**
 * Very high security password hashing:
 * - Argon2id
 * - strong params on hash()
 * - verify() reads parameters from encoded hash (no options needed)
 */

export async function hashPassword(pw: string): Promise<string> {
  return argon2.hash(pw, {
    type: argon2.argon2id,
    timeCost: 3,
    memoryCost: 19456,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, pw: string): Promise<boolean> {
  return argon2.verify(hash, pw); // ✅ no { type } to satisfy your typings
}
