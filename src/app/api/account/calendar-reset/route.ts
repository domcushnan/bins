import { NextRequest, NextResponse } from 'next/server';
import { jsonError, sameOrigin, userFromRequest } from '@/lib/bins/accounts/request';
import { resetCalendarToken } from '@/lib/bins/accounts/store';

// POST /api/account/calendar-reset — new calendar link; the old one stops working.
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError('Forbidden', 403);
  const user = await userFromRequest(req).catch(() => null);
  if (!user) return jsonError('Sign in first', 401);
  try {
    await resetCalendarToken(user.id);
  } catch (err) {
    console.error('[bins/account/calendar-reset]', err);
    return jsonError('Couldn’t reset just now. Please try again.', 500);
  }
  return NextResponse.json({ ok: true });
}
