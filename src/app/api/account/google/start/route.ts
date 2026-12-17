import { NextRequest, NextResponse } from 'next/server';
import { accountsEnabled, googleConfigured, OAUTH_COOKIE, siteOrigin, TERMS_VERSION } from '@/lib/bins/accounts/config';
import { startGoogle } from '@/lib/bins/accounts/google';

// GET /api/account/google/start?accept=1 — the sign-in page links here once
// the terms box is ticked.
export async function GET(req: NextRequest) {
  if (!accountsEnabled() || !googleConfigured()) return new Response('Not found', { status: 404 });
  const origin = siteOrigin(req.nextUrl.origin);
  if (req.nextUrl.searchParams.get('accept') !== '1') {
    return NextResponse.redirect(`${origin}/signin?error=terms`, 303);
  }
  const { url, cookie } = startGoogle(origin, TERMS_VERSION);
  const res = NextResponse.redirect(url, 303);
  res.cookies.set(OAUTH_COOKIE, cookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/account/google',
    maxAge: 600,
  });
  return res;
}
