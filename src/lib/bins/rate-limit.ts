/**
 * Small fixed-window rate limiter kept in memory.
 *
 * Each server instance keeps its own counts, so this caps bursts from one
 * client rather than giving an exact global limit. It is enough to stop a
 * single bot from driving many live council lookups through one instance.
 * A platform-level rule (Vercel firewall) can be added on top for a hard cap.
 */

interface Window {
  start: number
  count: number
}

const windows = new Map<string, Window>()
const MAX_KEYS = 10_000

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): RateLimitResult {
  let w = windows.get(key)
  if (!w || now - w.start >= windowMs) {
    if (!w && windows.size >= MAX_KEYS) pruneExpired(windowMs, now)
    w = { start: now, count: 0 }
    windows.set(key, w)
  }
  w.count += 1
  const allowed = w.count <= limit
  return {
    allowed,
    remaining: Math.max(0, limit - w.count),
    retryAfterSeconds: allowed ? 0 : Math.ceil((w.start + windowMs - now) / 1000),
  }
}

function pruneExpired(windowMs: number, now: number) {
  for (const [k, w] of windows) {
    if (now - w.start >= windowMs) windows.delete(k)
  }
  // Still full: drop the oldest entries rather than grow without bound.
  if (windows.size >= MAX_KEYS) {
    const excess = windows.size - MAX_KEYS + 1
    let i = 0
    for (const k of windows.keys()) {
      if (i++ >= excess) break
      windows.delete(k)
    }
  }
}

/** Best-effort client address from the proxy headers Vercel sets. */
export function clientKey(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')
  const first = forwarded?.split(',')[0]?.trim()
  return first || headers.get('x-real-ip') || 'unknown'
}

/** Test helper. */
export function resetRateLimits() {
  windows.clear()
}
