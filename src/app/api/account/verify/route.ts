import { NextRequest, NextResponse } from 'next/server';
import { accountsEnabled } from '@/lib/bins/accounts/config';
import { jsonError, sameOrigin, setSessionCookie } from '@/lib/bins/accounts/request';
import { consumeLoginToken, findOrCreateUser } from '@/lib/bins/accounts/store';

// POST /api/account/verify  { token }
// Called by the /signin/confirm page when the person presses "Sign in", not on
// link open, so email scanners that prefetch links don't use up the token.
export async function POST(req: NextRequest) {
  if (!accountsEnabled()) return jsonError('Accounts are not open yet', 404);
  if (!sameOrigin(req)) return jsonError('Forbidden', 403);

  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  if (!token || token.length > 100) return jsonError('That link isn’t valid', 400);

  try {
    const consumed = await consumeLoginToken(token);
    if (!consumed) return jsonError('That link has expired or was already used', 410);
    const user = await findOrCreateUser(consumed.email, consumed.termsVersion);
    const res = NextResponse.json({ ok: true });
    setSessionCookie(res, user.id);
    return res;
  } catch (err) {
    console.error('[bins/account/verify]', err);
    return jsonError('Something went wrong. Please try again.', 500);
  }
}
