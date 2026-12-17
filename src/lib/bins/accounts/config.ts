/**
 * Free beta accounts are off unless BINS_ACCOUNTS_ENABLED=true and the
 * signing secret is set, so the code can ship before email sending is ready.
 */
export function accountsEnabled(): boolean {
  return process.env.BINS_ACCOUNTS_ENABLED === 'true' && authSecret() !== null;
}

export function authSecret(): string | null {
  const s = process.env.BINS_AUTH_SECRET;
  return s && s.length >= 32 ? s : null;
}

export const SESSION_COOKIE = 'bins_session';
export const SESSION_DAYS = 90;
export const LOGIN_TOKEN_MINUTES = 20;

/** Public origin for links in emails and calendar feeds. */
export function siteOrigin(fallback?: string): string {
  return process.env.BINS_SITE_URL?.replace(/\/$/, '') || fallback || 'https://bins.domcushnan.com';
}

/** Bump when /terms changes in a way people should agree to again. */
export const TERMS_VERSION = '2026-12-17';

/** Google sign-in is offered when its OAuth client is configured. */
export function googleConfigured(): boolean {
  return Boolean(process.env.BINS_GOOGLE_CLIENT_ID && process.env.BINS_GOOGLE_CLIENT_SECRET);
}

export const OAUTH_COOKIE = 'bins_oauth';
