import { NextRequest, NextResponse } from 'next/server';
import { accountsEnabled, siteOrigin, TERMS_VERSION } from '@/lib/bins/accounts/config';
import { sendSignInEmail } from '@/lib/bins/accounts/email';
import { jsonError, sameOrigin } from '@/lib/bins/accounts/request';
import { normaliseEmail } from '@/lib/bins/accounts/session';
import { createLoginToken } from '@/lib/bins/accounts/store';
import { checkRateLimit, clientKey } from '@/lib/bins/rate-limit';

const WINDOW_MS = 15 * 60_000;

// POST /api/account/login  { email }
// Emails a single-use sign-in link. Answers the same whether or not the
// address already has an account.
export async function POST(req: NextRequest) {
  if (!accountsEnabled()) return jsonError('Accounts are not open yet', 404);
  if (!sameOrigin(req)) return jsonError('Forbidden', 403);

  const body = (await req.json().catch(() => null)) as { email?: unknown; acceptTerms?: unknown } | null;
  const email = normaliseEmail(body?.email);
  if (!email) return jsonError('Enter a valid email address', 400);
  if (body?.acceptTerms !== true) return jsonError('Please agree to the terms to continue', 400);

  const byIp = checkRateLimit(`login-ip:${clientKey(req.headers)}`, 5, WINDOW_MS);
  const byEmail = checkRateLimit(`login-email:${email}`, 3, WINDOW_MS);
  if (!byIp.allowed || !byEmail.allowed) {
    return jsonError('Too many sign-in emails. Try again in a few minutes.', 429);
  }

  try {
    const token = await createLoginToken(email, TERMS_VERSION);
    const link = `${siteOrigin(req.nextUrl.origin)}/signin/confirm#${token}`;
    await sendSignInEmail(email, link);
  } catch (err) {
    console.error('[bins/account/login]', err);
    return jsonError('We couldn’t send the email just now. Please try again shortly.', 502);
  }
  return NextResponse.json({ ok: true });
}
