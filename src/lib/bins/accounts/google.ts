import { createHash } from 'node:crypto';
import { newToken } from './session';

/**
 * Sign in with Google (OpenID Connect, authorisation code flow with PKCE).
 * Only the email address is requested. The ID token comes straight from
 * Google's token endpoint over TLS, so its claims are checked but its
 * signature need not be (OpenID Connect Core 3.1.3.7).
 */

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface OAuthStart {
  url: string;
  /** Value for the short-lived httpOnly cookie: state.verifier.termsVersion */
  cookie: string;
}

export function redirectUri(origin: string): string {
  return `${origin}/api/account/google/callback`;
}

export function startGoogle(origin: string, termsVersion: string): OAuthStart {
  const state = newToken(24);
  const verifier = newToken(48);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const params = new URLSearchParams({
    client_id: process.env.BINS_GOOGLE_CLIENT_ID ?? '',
    redirect_uri: redirectUri(origin),
    response_type: 'code',
    scope: 'openid email',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return { url: `${AUTH_URL}?${params}`, cookie: `${state}.${verifier}.${termsVersion}` };
}

export function readOAuthCookie(value: string | undefined): { state: string; verifier: string; termsVersion: string } | null {
  const parts = value?.split('.') ?? [];
  if (parts.length !== 3 || parts.some(p => !p)) return null;
  return { state: parts[0], verifier: parts[1], termsVersion: parts[2] };
}

/** Exchanges the code and returns the verified email, or throws. */
export async function finishGoogle(
  code: string,
  verifier: string,
  origin: string,
  fetchImpl: FetchLike = fetch,
  now = Date.now(),
): Promise<string> {
  const clientId = process.env.BINS_GOOGLE_CLIENT_ID ?? '';
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: process.env.BINS_GOOGLE_CLIENT_SECRET ?? '',
      redirect_uri: redirectUri(origin),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }).toString(),
  });
  if (!res.ok) throw new Error(`Google token exchange failed: ${res.status}`);
  const { id_token } = (await res.json()) as { id_token?: string };
  const payload = id_token?.split('.')[1];
  if (!payload) throw new Error('Google returned no ID token');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
    iss?: string; aud?: string; exp?: number; email?: string; email_verified?: boolean;
  };
  if (!claims.iss || !ISSUERS.has(claims.iss)) throw new Error('Unexpected ID token issuer');
  if (claims.aud !== clientId) throw new Error('ID token is for another client');
  if (!claims.exp || claims.exp * 1000 < now) throw new Error('ID token expired');
  if (!claims.email || claims.email_verified !== true) throw new Error('Google email not verified');
  return claims.email.toLowerCase();
}
