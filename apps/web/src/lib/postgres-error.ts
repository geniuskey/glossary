/** 원인 사슬에서 첫 SQLSTATE를 찾는다. Drizzle이 드라이버 예외를 cause로 감싼다. */
export function sqlState(error: unknown): string | null {
  const seen = new Set<unknown>();
  while (error && typeof error === "object" && !seen.has(error)) {
    seen.add(error);
    const candidate = error as { code?: unknown; cause?: unknown };
    if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) return candidate.code;
    error = candidate.cause;
  }
  return null;
}

/** Drizzle 0.44+ wraps driver errors in DrizzleQueryError.cause. */
export function isUniqueViolation(error: unknown, constraints: readonly string[]): boolean {
  const seen = new Set<unknown>();
  while (error && typeof error === "object" && !seen.has(error)) {
    seen.add(error);
    const candidate = error as { code?: unknown; constraint_name?: unknown; cause?: unknown };
    if (candidate.code === "23505" && typeof candidate.constraint_name === "string" && constraints.includes(candidate.constraint_name)) return true;
    error = candidate.cause;
  }
  return false;
}
