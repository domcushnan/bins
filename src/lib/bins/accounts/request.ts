import { NextResponse } from 'next/server';
import { accountsEnabled, authSecret, SESSION_COOKIE, SESSION_DAYS } from './config';
import { signSession, verifySession } from './session';
import { getUser, type BinUser } from './store';

/**
 * Refuses state-changing requests sent from another site. The session cookie
 * is SameSite=Lax as well; this is a second check.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return req.headers.get('sec-fetch-site') !== 'cross-site';
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get('cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

/** The signed-in user for a request, or null. */
export async function userFromRequest(req: Request): Promise<BinUser | null> {
  return userFromCookie(readCookie(req, SESSION_COOKIE));
}

export async function userFromCookie(value: string | undefined): Promise<BinUser | null> {
  const secret = authSecret();
  if (!secret || !accountsEnabled()) return null;
  const id = verifySession(value, secret);
  return id ? getUser(id) : null;
}

export function setSessionCookie(res: NextResponse, userId: string) {
  const secret = authSecret();
  if (!secret) throw new Error('BINS_AUTH_SECRET is not set');
  res.cookies.set(SESSION_COOKIE, signSession(userId, secret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
}

export function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}
