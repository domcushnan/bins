import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie, jsonError, sameOrigin } from '@/lib/bins/accounts/request';

// POST /api/account/logout
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError('Forbidden', 403);
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
