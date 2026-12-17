import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie, jsonError, sameOrigin, userFromRequest } from '@/lib/bins/accounts/request';
import { deleteUser } from '@/lib/bins/accounts/store';

// POST /api/account/delete — removes the account and saved address for good.
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError('Forbidden', 403);
  const user = await userFromRequest(req).catch(() => null);
  if (!user) return jsonError('Sign in first', 401);
  try {
    await deleteUser(user);
  } catch (err) {
    console.error('[bins/account/delete]', err);
    return jsonError('Couldn’t delete just now. Please try again.', 500);
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
