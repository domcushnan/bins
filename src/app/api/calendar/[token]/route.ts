import { NextRequest } from 'next/server';
import { accountsEnabled, siteOrigin } from '@/lib/bins/accounts/config';
import { buildCalendar } from '@/lib/bins/accounts/ics';
import { getSavedAddress, getUserByCalendarToken } from '@/lib/bins/accounts/store';
import { checkRateLimit, clientKey } from '@/lib/bins/rate-limit';
import type { BinSchedule } from '@/lib/bins/types';

// The schedule endpoint may need a live council lookup.
export const maxDuration = 60;

// GET /api/calendar/<token>.ics — private calendar feed for a saved address.
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!accountsEnabled()) return new Response('Not found', { status: 404 });
  const limit = checkRateLimit(`calendar:${clientKey(req.headers)}`, 60, 60_000);
  if (!limit.allowed) return new Response('Too many requests', { status: 429 });

  const { token: raw } = await params;
  const token = raw.replace(/\.ics$/, '');
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return new Response('Not found', { status: 404 });

  const user = await getUserByCalendarToken(token).catch(() => null);
  if (!user) return new Response('Not found', { status: 404 });
  const saved = await getSavedAddress(user.id).catch(() => null);

  let schedule: BinSchedule | null = null;
  if (saved?.source === 'council') {
    // Same path as the lookup page, so the feed shares its cache and fallbacks.
    const res = await fetch(new URL('/api/bins/schedule', req.nextUrl.origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gss_code: saved.gss_code, uprn: saved.uprn, postcode: saved.postcode, address: saved.address }),
      cache: 'no-store',
    }).catch(() => null);
    if (res?.ok) schedule = (await res.json()) as BinSchedule;
    else if (res) console.warn('[bins/calendar] schedule lookup failed', res.status);
    else console.warn('[bins/calendar] schedule lookup failed to connect');
    // On failure, return a temporary error so calendar apps keep their last copy.
    if (!schedule) return new Response('Try again later', { status: 503, headers: { 'Retry-After': '3600' } });
  }

  const body = buildCalendar({
    code: schedule?.gss_code ?? saved?.gss_code ?? undefined,
    stale: schedule?.stale,
    council: schedule?.council ?? '',
    collections: schedule?.collections ?? [],
    uidSeed: user.id,
    siteUrl: siteOrigin(req.nextUrl.origin),
  });
  return new Response(body, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="bin-days.ics"',
      'Cache-Control': 'private, max-age=3600',
    },
  });
}
