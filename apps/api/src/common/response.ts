export function ok<T>(data?: T) {
  return { ok: true as const, data: data ?? null };
}

export function fail(error: string, data?: unknown) {
  // Keep this for internal use only (controllers should prefer publicError).
  return { ok: false as const, error, data: data ?? undefined };
}
