'use client';

import Link from 'next/link';
import { useState } from 'react';

const ERRORS: Record<string, string> = {
  terms: 'Please agree to the terms to continue.',
  cancelled: 'Google sign-in was cancelled.',
  expired: 'That sign-in took too long. Please try again.',
  google: 'Google sign-in didn’t work just now. Please try again.',
};

export default function SignInForm({
  google,
  email: emailOn,
  error: initialError,
}: {
  google: boolean;
  email: boolean;
  error?: string;
}) {
  const [email, setEmail] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>(initialError ? 'error' : 'idle');
  const [error, setError] = useState(initialError ? (ERRORS[initialError] ?? ERRORS.google) : '');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('sending');
    const res = await fetch('/api/account/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, acceptTerms: agreed }),
    }).catch(() => null);
    if (res?.ok) {
      setState('sent');
      return;
    }
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    setError(body?.error ?? 'We couldn’t connect. Check your connection and try again.');
    setState('error');
  }

  if (state === 'sent') {
    return (
      <div className="k-account-sent" role="status">
        <h2 className="k-section-title">Check your email</h2>
        <p>We&rsquo;ve sent a sign-in link to <strong>{email}</strong>. It works once and expires in 20 minutes.</p>
        <button className="k-link" onClick={() => setState('idle')}>Use a different email</button>
      </div>
    );
  }

  return (
    <div className="k-account-form">
      <label className="k-terms">
        <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} />
        <span>
          I agree to the <Link href="/terms" className="k-link" target="_blank">terms</Link> and have read the{' '}
          <Link href="/privacy" className="k-link" target="_blank">privacy notice</Link>.
        </span>
      </label>

      {google && (
        <a
          className={`k-google${agreed ? '' : ' k-google--off'}`}
          href={agreed ? '/api/account/google/start?accept=1' : undefined}
          aria-disabled={!agreed}
          onClick={e => {
            if (!agreed) {
              e.preventDefault();
              setError(ERRORS.terms);
              setState('error');
            }
          }}
        >
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
            <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
          </svg>
          Continue with Google
        </a>
      )}

      {google && emailOn && <p className="k-or"><span>or</span></p>}

      {emailOn && (
        <form onSubmit={submit}>
          <label className="k-label" htmlFor="email">Your email</label>
          <div className="k-search-row">
            <input
              id="email"
              className="k-input k-input--email"
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              autoComplete="email"
            />
            <button type="submit" className="k-btn" disabled={state === 'sending' || !agreed}>
              {state === 'sending' ? 'Sending…' : 'Email me a link'}
            </button>
          </div>
        </form>
      )}

      {state === 'error' && <p className="k-form-error" role="alert">{error}</p>}
    </div>
  );
}
