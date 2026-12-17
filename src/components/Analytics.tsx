'use client';

import Link from 'next/link';
import Script from 'next/script';
import { useSyncExternalStore } from 'react';

/**
 * Google Analytics, loaded only after the visitor agrees.
 *
 * Nothing from Google is fetched until "Accept" is pressed, so no analytics
 * cookies are set without consent (UK PECR). The choice is kept in
 * localStorage; /privacy has a button to change it.
 */

export const CONSENT_KEY = 'bins-analytics-consent';
// Set in Vercel. The ID is public (it ships in every page). Unset = no banner, no analytics.
const MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? '';

type Consent = 'granted' | 'denied' | null;
const CHANGE_EVENT = 'bins-consent-change';

function readConsent(): Consent {
  try {
    const v = window.localStorage.getItem(CONSENT_KEY);
    return v === 'granted' || v === 'denied' ? v : null;
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

export default function Analytics() {
  // 'pending' on the server and during hydration, so the banner never flashes
  // for someone who has already chosen.
  const consent = useSyncExternalStore<Consent | 'pending'>(subscribe, readConsent, () => 'pending');

  if (!MEASUREMENT_ID || consent === 'pending') return null;

  const choose = (value: 'granted' | 'denied') => {
    try {
      window.localStorage.setItem(CONSENT_KEY, value);
    } catch {
      // Storage blocked: the banner will ask again next time.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  };

  if (consent === 'granted') {
    return (
      <>
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(MEASUREMENT_ID)}`}
          strategy="afterInteractive"
        />
        <Script id="ga-init" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', ${JSON.stringify(MEASUREMENT_ID)}, { anonymize_ip: true });`}
        </Script>
      </>
    );
  }

  if (consent === 'denied') return null;

  return (
    <div className="k-consent" role="region" aria-label="Cookie choice">
      <p>
        Can we count visits with Google Analytics? It sets cookies and helps keep this site
        running. <Link href="/privacy" className="k-link">More about this</Link>
      </p>
      <div className="k-consent-actions">
        <button type="button" className="k-consent-btn" onClick={() => choose('denied')}>
          No thanks
        </button>
        <button type="button" className="k-consent-btn k-consent-btn--yes" onClick={() => choose('granted')}>
          Accept
        </button>
      </div>
    </div>
  );
}

/** Clears the stored choice and Google Analytics cookies, then reloads. */
export function ChangeConsentButton() {
  const reset = () => {
    try {
      window.localStorage.removeItem(CONSENT_KEY);
    } catch {
      // ignore
    }
    const host = window.location.hostname;
    const domains = ['', host, `.${host}`, `.${host.split('.').slice(-2).join('.')}`];
    for (const name of document.cookie.split(';').map((c) => c.split('=')[0].trim())) {
      if (name === '_ga' || name.startsWith('_ga_') || name === '_gid') {
        for (const d of domains) {
          document.cookie = `${name}=; Max-Age=0; path=/${d ? `; domain=${d}` : ''}`;
        }
      }
    }
    window.location.reload();
  };
  return (
    <button type="button" className="k-consent-btn" onClick={reset}>
      Change my cookie choice
    </button>
  );
}
