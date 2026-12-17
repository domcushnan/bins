'use client';

import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { PENDING_SAVE_KEY, type PendingAddress } from '@/lib/bins/accounts/pending';

async function post(path: string, method = 'POST', body?: unknown): Promise<string | null> {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => null);
  if (res?.ok) return null;
  const data = (await res?.json().catch(() => null)) as { error?: string } | null;
  return data?.error ?? 'We couldn’t connect. Please try again.';
}

export function RemoveAddressButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="k-link"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const err = await post('/api/account/address', 'DELETE');
        if (err) alert(err);
        setBusy(false);
        router.refresh();
      }}
    >
      Remove address
    </button>
  );
}

const noSubscribe = () => () => {};
function readPending(): string | null {
  try {
    return localStorage.getItem(PENDING_SAVE_KEY);
  } catch {
    return null;
  }
}

/** Offers to save an address the person looked up before signing in. */
export function PendingSave() {
  const router = useRouter();
  const [dismissed, setDismissed] = useState(false);
  const raw = useSyncExternalStore(noSubscribe, readPending, () => null);
  let pending: PendingAddress | null = null;
  try {
    pending = raw ? (JSON.parse(raw) as PendingAddress) : null;
  } catch { /* ignore */ }
  if (!pending || dismissed) return null;
  return (
    <div className="k-account-pending">
      <p>Save <strong>{pending.address}</strong> as your address?</p>
      <p className="k-account-row">
        <button
          className="k-btn"
          onClick={async () => {
            const err = await post('/api/account/address', 'POST', pending);
            localStorage.removeItem(PENDING_SAVE_KEY);
            setDismissed(true);
            if (err) alert(err);
            router.refresh();
          }}
        >
          Save it
        </button>
        <button
          className="k-link"
          onClick={() => {
            localStorage.removeItem(PENDING_SAVE_KEY);
            setDismissed(true);
          }}
        >
          No thanks
        </button>
      </p>
    </div>
  );
}

export function CalendarLinks({ feed }: { feed: string }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const webcal = feed.replace(/^https?:/, 'webcal:');
  const google = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`;
  return (
    <>
      <p className="k-account-row">
        <a className="k-btn" href={webcal}>Apple or Outlook</a>
        <a className="k-btn k-btn--quiet" href={google} target="_blank" rel="noopener noreferrer">Google Calendar</a>
      </p>
      <p className="k-account-row">
        <button
          className="k-link"
          onClick={async () => {
            await navigator.clipboard.writeText(feed).catch(() => undefined);
            setCopied(true);
          }}
        >
          {copied ? 'Copied' : 'Copy the link'}
        </button>
        <button
          className="k-link"
          onClick={async () => {
            if (!confirm('Make a new calendar link? The old one will stop updating.')) return;
            const err = await post('/api/account/calendar-reset');
            if (err) alert(err);
            router.refresh();
          }}
        >
          Make a new link
        </button>
      </p>
    </>
  );
}

export function DangerZone() {
  const router = useRouter();
  return (
    <p className="k-account-row">
      <button
        className="k-link"
        onClick={async () => {
          await post('/api/account/logout');
          router.replace('/');
          router.refresh();
        }}
      >
        Sign out
      </button>
      <button
        className="k-link k-link--danger"
        onClick={async () => {
          if (!confirm('Delete your account and saved address? This can’t be undone.')) return;
          const err = await post('/api/account/delete');
          if (err) {
            alert(err);
            return;
          }
          router.replace('/');
          router.refresh();
        }}
      >
        Delete my account
      </button>
    </p>
  );
}
