import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * True only when BINS_DEBUG_TOKEN is set and the request's
 * `x-bins-debug-token` header matches it. Compares fixed-length digests in
 * constant time, so response timing does not leak how much of a guess matched.
 */
export function hasDebugToken(headers: Headers, expected = process.env.BINS_DEBUG_TOKEN): boolean {
  const given = headers.get('x-bins-debug-token');
  if (!expected || !given) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}
