import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { accountsEnabled, googleConfigured, OAUTH_COOKIE, siteOrigin } from '@/lib/bins/accounts/config';
import { finishGoogle, readOAuthCookie } from '@/lib/bins/accounts/google';
import { setSessionCookie } from '@/lib/bins/accounts/request';
import { findOrCreateUser } from '@/lib/bins/accounts/store';

function same(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// GET /api/account/google/callback?code=…&state=… — Google sends people back here.
export async function GET(req: NextRequest) {
  if (!accountsEnabled() || !googleConfigured()) return new Response('Not found', { status: 404 });
  const origin = siteOrigin(req.nextUrl.origin);
  const fail = (why: string) => {
    const res = NextResponse.redirect(`${origin}/signin?error=${why}`, 303);
    res.cookies.set(OAUTH_COOKIE, '', { path: '/api/account/google', maxAge: 0 });
    return res;
  };

  const saved = readOAuthCookie(req.cookies.get(OAUTH_COOKIE)?.value);
  const state = req.nextUrl.searchParams.get('state') ?? '';
  const code = req.nextUrl.searchParams.get('code') ?? '';
  if (req.nextUrl.searchParams.get('error')) return fail('cancelled');
  if (!saved || !code || !same(state, saved.state)) return fail('expired');

  try {
    const email = await finishGoogle(code, saved.verifier, origin);
    const user = await findOrCreateUser(email, saved.termsVersion);
    const res = NextResponse.redirect(`${origin}/account`, 303);
    res.cookies.set(OAUTH_COOKIE, '', { path: '/api/account/google', maxAge: 0 });
    setSessionCookie(res, user.id);
    return res;
  } catch (err) {
    console.error('[bins/account/google]', err);
    return fail('google');
  }
}
