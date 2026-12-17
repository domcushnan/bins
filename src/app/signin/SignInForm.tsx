'use client';

import { useState } from 'react';

export default function SignInForm() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('sending');
    const res = await fetch('/api/account/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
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
    <form onSubmit={submit} className="k-account-form">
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
        <button type="submit" className="k-btn" disabled={state === 'sending'}>
          {state === 'sending' ? 'Sending…' : 'Email me a link'}
        </button>
      </div>
      {state === 'error' && <p className="k-form-error" role="alert">{error}</p>}
    </form>
  );
}
