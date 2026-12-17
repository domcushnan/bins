'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';

// The token is in the URL fragment, so it never reaches server logs, and it is
// only used when the person presses the button (email scanners don't).
const noSubscribe = () => () => {};

export default function ConfirmButton() {
  const router = useRouter();
  const token = useSyncExternalStore(noSubscribe, () => window.location.hash.slice(1), () => null);
  const [state, setState] = useState<'idle' | 'working' | 'error'>('idle');
  const [error, setError] = useState('');

  async function confirm() {
    setState('working');
    const res = await fetch('/api/account/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    }).catch(() => null);
    if (res?.ok) {
      router.replace('/account');
      return;
    }
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    setError(body?.error ?? 'We couldn’t connect. Please try again.');
    setState('error');
  }

  if (token === null) return null;
  if (token === '' || state === 'error') {
    return (
      <>
        <p>{error || 'That link is missing its code.'} Ask for a new one.</p>
        <Link href="/signin" className="k-btn">Get a new link</Link>
      </>
    );
  }
  return (
    <>
      <p>Press the button to finish signing in on this device.</p>
      <button className="k-btn" onClick={confirm} disabled={state === 'working'}>
        {state === 'working' ? 'Signing in…' : 'Sign in'} <span aria-hidden>→</span>
      </button>
    </>
  );
}
