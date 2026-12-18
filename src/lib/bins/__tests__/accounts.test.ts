// Free beta accounts: session cookie, calendar feed, and the sign-in routes
// with the store and email mocked. Made-up emails and UPRNs only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { normaliseEmail, signSession, verifySession } from '../accounts/session';
import { buildCalendar, fold } from '../accounts/ics';

const SECRET = 'x'.repeat(40);

describe('session cookie', () => {
  it('round-trips a user id', () => {
    const v = signSession('user-1', SECRET, 1_000);
    expect(verifySession(v, SECRET, 2_000)).toBe('user-1');
  });
  it('rejects tampering, a wrong secret and expiry', () => {
    const v = signSession('user-1', SECRET, 1_000);
    const [payload, mac] = v.split('.');
    const forged = Buffer.from(JSON.stringify({ u: 'user-2', e: 9e15 })).toString('base64url');
    expect(verifySession(`${forged}.${mac}`, SECRET, 2_000)).toBeNull();
    expect(verifySession(`${payload}.${mac}x`, SECRET, 2_000)).toBeNull();
    expect(verifySession(v, 'y'.repeat(40), 2_000)).toBeNull();
    expect(verifySession(v, SECRET, 1_000 + 91 * 86_400_000)).toBeNull();
    expect(verifySession(undefined, SECRET)).toBeNull();
    expect(verifySession('garbage', SECRET)).toBeNull();
  });
  it('normalises emails', () => {
    expect(normaliseEmail('  Someone@Example.COM ')).toBe('someone@example.com');
    expect(normaliseEmail('not an email')).toBeNull();
    expect(normaliseEmail(42)).toBeNull();
  });
});

describe('calendar feed', () => {
  const ics = buildCalendar({
    council: 'Testshire Council',
    collections: [
      { bin_type: 'general', date: '2027-01-05', colour: 'black', frequency: 'fortnightly' },
      { bin_type: 'recycling', date: '2027-01-05', colour: 'blue', frequency: 'fortnightly' },
      { bin_type: 'garden', date: '2027-01-12', colour: 'brown', frequency: 'unknown' },
      { bin_type: 'food', date: 'not-a-date', colour: 'green', frequency: 'weekly' },
    ],
    uidSeed: 'user-1',
    siteUrl: 'https://bins.example.com',
    now: new Date('2027-01-01T10:00:00Z'),
  });

  it('has one all-day event per day with an evening-before reminder', () => {
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270105');
    expect(ics).toContain('DTEND;VALUE=DATE:20270106');
    expect(ics).toContain('SUMMARY:Bins: General waste\\, Recycling');
    expect(ics).toContain('TRIGGER:-PT5H');
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('keeps UIDs stable and lines within 75 octets', () => {
    const again = buildCalendar({
      council: 'Testshire Council', collections: [{ bin_type: 'general', date: '2027-01-05', colour: 'black', frequency: 'fortnightly' }],
      uidSeed: 'user-1', siteUrl: 'https://bins.example.com',
    });
    const uid = (s: string) => s.match(/UID:20270105-[^\r]+/)?.[0];
    expect(uid(again)).toBe(uid(ics));
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });

  it('folds long lines with a leading space', () => {
    const folded = fold('DESCRIPTION:' + 'a'.repeat(200));
    expect(folded.split('\r\n').slice(1).every(l => l.startsWith(' '))).toBe(true);
    expect(folded.replace(/\r\n /g, '')).toBe('DESCRIPTION:' + 'a'.repeat(200));
  });
});

// ─── Routes ──────────────────────────────────────────────────────────────────

const store = vi.hoisted(() => ({
  tokens: new Map<string, { email: string; used: boolean; terms: string }>(),
  users: new Map<string, { id: string; email: string; calendar_token: string; terms_version?: string | null }>(),
  sent: [] as { to: string; link: string }[],
}));

vi.mock('@/lib/bins/accounts/store', () => ({
  createLoginToken: async (email: string, terms: string) => {
    const t = `tok${store.tokens.size}`;
    store.tokens.set(t, { email, used: false, terms });
    return t;
  },
  consumeLoginToken: async (t: string) => {
    const row = store.tokens.get(t);
    if (!row || row.used) return null;
    row.used = true;
    return { email: row.email, termsVersion: row.terms };
  },
  findOrCreateUser: async (email: string, terms: string | null) => {
    let u = [...store.users.values()].find(x => x.email === email);
    if (!u) {
      u = { id: `u${store.users.size}`, email, calendar_token: 'c'.repeat(32) };
      store.users.set(u.id, u);
    }
    if (terms) u.terms_version = terms;
    return u;
  },
  getUser: async (id: string) => store.users.get(id) ?? null,
  getSavedAddress: async () => null,
}));

vi.mock('@/lib/bins/accounts/email', () => ({
  sendSignInEmail: async (to: string, link: string) => {
    store.sent.push({ to, link });
  },
}));

function req(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`https://bins.example.com${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', host: 'bins.example.com', origin: 'https://bins.example.com', ...headers },
    body: JSON.stringify(body),
  });
}

describe('sign-in routes', () => {
  beforeEach(async () => {
    vi.stubEnv('BINS_ACCOUNTS_ENABLED', 'true');
    vi.stubEnv('BINS_AUTH_SECRET', SECRET);
    vi.stubEnv('BINS_SITE_URL', 'https://bins.example.com');
    store.tokens.clear();
    store.users.clear();
    store.sent.length = 0;
    (await import('../rate-limit')).resetRateLimits();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('is hidden when accounts are off', async () => {
    vi.stubEnv('BINS_ACCOUNTS_ENABLED', '');
    const { POST } = await import('@/app/api/account/login/route');
    expect((await POST(req('/api/account/login', { email: 'a@example.com', acceptTerms: true }))).status).toBe(404);
  });

  it('emails a link with the token in the fragment, then signs in once', async () => {
    const login = (await import('@/app/api/account/login/route')).POST;
    const verify = (await import('@/app/api/account/verify/route')).POST;

    const res = await login(req('/api/account/login', { email: ' A@Example.com ', acceptTerms: true }));
    expect(res.status).toBe(200);
    expect(store.sent).toHaveLength(1);
    expect(store.sent[0].to).toBe('a@example.com');
    expect(store.sent[0].link).toBe('https://bins.example.com/signin/confirm#tok0');

    const ok = await verify(req('/api/account/verify', { token: 'tok0' }));
    expect(ok.status).toBe(200);
    const cookie = ok.cookies.get('bins_session');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('lax');
    expect(verifySession(cookie?.value, SECRET)).toBe('u0');

    expect((await verify(req('/api/account/verify', { token: 'tok0' }))).status).toBe(410);
    expect(store.users.get('u0')?.terms_version).toBe('2026-12-17');
  });

  it('refuses sign-in without agreeing to the terms', async () => {
    const login = (await import('@/app/api/account/login/route')).POST;
    expect((await login(req('/api/account/login', { email: 'a@example.com' }))).status).toBe(400);
    expect((await login(req('/api/account/login', { email: 'a@example.com', acceptTerms: 'yes' }))).status).toBe(400);
    expect(store.sent).toHaveLength(0);
  });

  it('refuses cross-site posts and bad emails', async () => {
    const login = (await import('@/app/api/account/login/route')).POST;
    expect((await login(req('/api/account/login', { email: 'a@example.com', acceptTerms: true }, { origin: 'https://evil.example' }))).status).toBe(403);
    expect((await login(req('/api/account/login', { email: 'nope' }))).status).toBe(400);
    expect(store.sent).toHaveLength(0);
  });

  it('rate limits sign-in emails per address', async () => {
    const login = (await import('@/app/api/account/login/route')).POST;
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await login(req('/api/account/login', { email: 'b@example.com', acceptTerms: true }))).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it('me reports signed-in state from the cookie', async () => {
    const me = (await import('@/app/api/account/me/route')).GET;
    store.users.set('u9', { id: 'u9', email: 'c@example.com', calendar_token: 'c'.repeat(32) });
    const anon = await (await me(new NextRequest('https://bins.example.com/api/account/me'))).json();
    expect(anon).toEqual({ enabled: true, signedIn: false });
    const signed = await (
      await me(new NextRequest('https://bins.example.com/api/account/me', { headers: { cookie: `bins_session=${signSession('u9', SECRET)}` } }))
    ).json();
    expect(signed).toMatchObject({ enabled: true, signedIn: true, email: 'c@example.com', address: null });
  });
});

// ─── Google ──────────────────────────────────────────────────────────────────

describe('Google sign-in', () => {
  beforeEach(() => {
    vi.stubEnv('BINS_GOOGLE_CLIENT_ID', 'client-123');
    vi.stubEnv('BINS_GOOGLE_CLIENT_SECRET', 'secret-456');
  });
  afterEach(() => vi.unstubAllEnvs());

  const idToken = (claims: Record<string, unknown>) =>
    `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
  const good = { iss: 'https://accounts.google.com', aud: 'client-123', exp: 2_000_000_000, email: 'Person@Example.com', email_verified: true };
  const tokenFetch = (claims: Record<string, unknown>, status = 200) =>
    vi.fn(async () => new Response(JSON.stringify({ id_token: idToken(claims) }), { status }));

  it('builds a PKCE request for the email scope only', async () => {
    const { startGoogle, readOAuthCookie } = await import('../accounts/google');
    const { url, cookie } = startGoogle('https://bins.example.com', '2026-12-17');
    const u = new URL(url);
    expect(u.searchParams.get('scope')).toBe('openid email');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('redirect_uri')).toBe('https://bins.example.com/api/account/google/callback');
    const saved = readOAuthCookie(cookie);
    expect(saved?.state).toBe(u.searchParams.get('state'));
    expect(saved?.termsVersion).toBe('2026-12-17');
  });

  it('returns the verified email and sends the PKCE verifier', async () => {
    const { finishGoogle } = await import('../accounts/google');
    const f = tokenFetch(good);
    expect(await finishGoogle('code', 'verifier', 'https://bins.example.com', f, 1_000_000_000_000)).toBe('person@example.com');
    const body = new URLSearchParams((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.get('code_verifier')).toBe('verifier');
  });

  it.each([
    ['another audience', { ...good, aud: 'someone-else' }],
    ['another issuer', { ...good, iss: 'https://evil.example' }],
    ['an unverified email', { ...good, email_verified: false }],
    ['an expired token', { ...good, exp: 1 }],
  ])('rejects %s', async (_label, claims) => {
    const { finishGoogle } = await import('../accounts/google');
    await expect(finishGoogle('code', 'v', 'https://bins.example.com', tokenFetch(claims), 1_000_000_000_000)).rejects.toThrow();
  });

  it('rejects a failed token exchange', async () => {
    const { finishGoogle } = await import('../accounts/google');
    await expect(finishGoogle('code', 'v', 'https://bins.example.com', tokenFetch(good, 400))).rejects.toThrow();
  });
});

describe('calendar accuracy', () => {
  const input = {
    council: 'Test council', siteUrl: 'https://bins.example.com', uidSeed: 'test',
    collections: ['2027-02-28', '2027-02-29', '2027-13-01'].map(date => ({
      date, bin_type: 'recycling' as const, colour: 'blue', frequency: 'weekly' as const,
    })),
  };
  it('rejects impossible days and preserves separate recycling streams', () => {
    const text = buildCalendar({...input, code: 'S12000038'});
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(text).toContain('SUMMARY:Bins: Paper and cardboard');
    expect(text).toContain('DTEND;VALUE=DATE:20270301');
  });
  it.each([
    ['E09000033', 'Estimated'], ['W06000014', 'May include estimates'],
  ])('qualifies both the event and alarm for %s', (code, label) => {
    const text = buildCalendar({...input, code, stale: true,
      collections:input.collections.map(c=>({...c,dateSource:'estimate',collectionTimes:[]}))}).replace(/\r\n /g, '');
    expect(text).toContain(`SUMMARY:Older copy · ${label} — Bins:`);
    expect(text).toContain(`DESCRIPTION:Older copy · ${label} — ${code==='E09000033'?'Check tomorrow’s collection times':'Bins out tonight'}:`);
    expect(text).toContain('latest council check failed');
    expect(text).not.toContain('Dates from');
  });
});
