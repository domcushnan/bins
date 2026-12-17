'use client';
import '@/styles/account.css';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PENDING_SAVE_KEY, type PendingAddress } from '@/lib/bins/accounts/pending';
import type { BinSchedule } from '@/lib/bins/types';

export interface AccountState {
  enabled: boolean;
  signedIn: boolean;
  email?: string;
  address?: PendingAddress | null;
}

/** Who's visiting. Null while loading; accounts features stay hidden until it says enabled. */
export function useAccount(): [AccountState | null, (a: AccountState) => void] {
  const [state, setState] = useState<AccountState | null>(null);
  useEffect(() => {
    fetch('/api/account/me', { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<AccountState>) : null))
      .then(s => setState(s ?? { enabled: false, signedIn: false }))
      .catch(() => setState({ enabled: false, signedIn: false }));
  }, []);
  return [state, setState];
}

export function AccountPill({ account }: { account: AccountState | null }) {
  if (!account?.enabled) return null;
  return (
    <Link href={account.signedIn ? '/account' : '/signin'} className="k-account-pill">
      {account.signedIn ? 'My account' : 'Sign in'}
      <span className="k-account-pill-beta">free beta</span>
    </Link>
  );
}

/** Save-this-address prompt under a schedule. */
export function SaveAddress({
  account,
  setAccount,
  schedule,
}: {
  account: AccountState | null;
  setAccount: (a: AccountState) => void;
  schedule: BinSchedule;
}) {
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle');
  if (!account?.enabled) return null;

  const address: PendingAddress = {
    source: 'council',
    gss_code: schedule.gss_code,
    uprn: schedule.uprn,
    postcode: schedule.postcode,
    address: schedule.address,
  };

  if (!account.signedIn) {
    return (
      <div className="k-save">
        <p><b>Want this every time?</b> Sign in to save your address and add your bin days to your calendar. Free during beta.</p>
        <Link
          href="/signin"
          className="k-btn k-btn--quiet"
          onClick={() => {
            try { localStorage.setItem(PENDING_SAVE_KEY, JSON.stringify(address)); } catch { /* ignore */ }
          }}
        >
          Sign in to save
        </Link>
      </div>
    );
  }

  const isSaved = account.address?.gss_code === address.gss_code && account.address?.uprn === address.uprn;
  if (isSaved) {
    return (
      <div className="k-save k-save--done">
        <p><b>This is your saved address.</b> Get reminders in your calendar from <Link href="/account" className="k-link">your account</Link>.</p>
      </div>
    );
  }

  return (
    <div className="k-save">
      <p>
        <b>{account.address ? 'Make this your address?' : 'Save this address?'}</b> The page will open straight to it next time.
        {state === 'error' && <span className="k-form-error"> Couldn&rsquo;t save. Try again.</span>}
      </p>
      <button
        className="k-btn k-btn--quiet"
        disabled={state === 'saving'}
        onClick={async () => {
          setState('saving');
          const res = await fetch('/api/account/address', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(address),
          }).catch(() => null);
          if (res?.ok) {
            setAccount({ ...account, address });
            setState('idle');
          } else setState('error');
        }}
      >
        {state === 'saving' ? 'Saving…' : 'Save as my address'}
      </button>
    </div>
  );
}
