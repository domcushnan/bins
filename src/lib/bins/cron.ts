import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

/**
 * True only when CRON_SECRET is set and the request carries
 * `Authorization: Bearer <CRON_SECRET>` (the header Vercel Cron sends).
 * Fails closed when the secret is missing, and compares fixed-length
 * digests in constant time.
 */
export function isAuthorizedCronRequest(
  req: { headers: Headers },
  secret = process.env.CRON_SECRET,
): boolean {
  if (!secret) return false;
  const given = req.headers.get('authorization');
  if (!given) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(`Bearer ${secret}`).digest();
  return timingSafeEqual(a, b);
}

/**
 * Logs the start and end of a cron run and turns an uncaught error into a
 * 500 JSON response, so a failure is visible in logs and to the scheduler.
 */
export async function withCronTracking(
  name: string,
  fn: () => Promise<Response>,
): Promise<Response> {
  const started = Date.now();
  console.log(`[cron:${name}] start`);
  try {
    const res = await fn();
    console.log(`[cron:${name}] end status=${res.status} duration_ms=${Date.now() - started}`);
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[cron:${name}] failed duration_ms=${Date.now() - started}: ${message}`);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
