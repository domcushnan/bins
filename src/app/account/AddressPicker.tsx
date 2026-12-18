'use client';

import CouncilDetail from '@/components/CouncilDetail';
import { nextStep, type Detail } from '@/lib/bins/steps';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { findAddresses } from '@/lib/bins/client';
import type { BinAddress } from '@/lib/bins/types';

type Step =
  | { name: 'detail'; kind: Detail; gssCode: string; council: string; postcode: string }
  | { name: 'postcode' }
  | { name: 'looking' }
  | { name: 'pick'; gssCode: string; addresses: BinAddress[] }
  | { name: 'typed'; reason?: string }
  | { name: 'saving' };

async function save(body: unknown): Promise<string | null> {
  const res = await fetch('/api/account/address', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (res?.ok) return null;
  const data = (await res?.json().catch(() => null)) as { error?: string } | null;
  return data?.error ?? 'We couldn’t connect. Please try again.';
}

/**
 * Sign-up address step: postcode, then pick from the council's own list. If
 * the address isn't there (or the council isn't covered), the person can type
 * it in; it's saved, but we can't fetch bin days for a typed address.
 */
export default function AddressPicker() {
  const router = useRouter();
  const [postcode, setPostcode] = useState('');
  const [line, setLine] = useState('');
  const [step, setStep] = useState<Step>({ name: 'postcode' });
  const [error, setError] = useState('');

  async function lookUp(e: React.FormEvent) {
    e.preventDefault();
    await search();
  }

  async function search(detail?: string) {
    setError('');
    setStep({ name: 'looking' });
    const result = await findAddresses(postcode.trim().toUpperCase(), fetch, detail);
    if (result.kind === 'addresses') {
      const { gssCode, councilName: council, addresses } = result;
      const step = nextStep(gssCode, addresses);
      const pc = addresses[0]?.postcode || postcode;
      if (step.kind === 'choose') setStep({ name: 'pick', gssCode, addresses: step.choices });
      else if (step.kind === 'direct') setStep({ name: 'pick', gssCode, addresses: [step.address] });
      else if (step.kind === 'unsupported' || step.kind === 'empty') setStep({ name: 'typed', reason: 'Council lookup unavailable. You can save your address manually.' });
      else setStep({ name: 'detail', kind: step.kind, council, gssCode, postcode: pc });
    }
    else if (result.kind === 'unsupported') setStep({ name: 'typed', reason: `We can’t look up ${result.councilName} yet, but you can save your address.` });
    else if (result.kind === 'no-addresses') setStep({ name: 'typed', reason: 'Your council lists no addresses for that postcode. You can type yours in.' });
    else {
      setError(`${result.error.title} ${result.error.detail}`);
      setStep({ name: 'postcode' });
    }
  }

  async function finish(body: unknown) {
    setStep({ name: 'saving' });
    const err = await save(body);
    if (err) {
      setError(err);
      setStep({ name: 'postcode' });
      return;
    }
    router.refresh();
  }

  if (step.name === 'saving') return <p className="k-hint">Saving…</p>;

  if (step.name === 'detail') return <CouncilDetail {...step} onBack={() => setStep({ name: 'postcode' })}
    onSubmit={value => step.kind === 'uprn'
      ? finish({ gss_code: step.gssCode, uprn: value, address: step.postcode, postcode: step.postcode })
      : search(value)} />;

  if (step.name === 'pick') {
    return (
      <div className="k-picker">
        <p>Which one&rsquo;s yours?</p>
        <div className="k-card k-addresses">
          {step.addresses.map(a => (
            <button
              key={a.uprn}
              className="k-address"
              onClick={() => finish({ gss_code: step.gssCode, uprn: a.uprn, postcode: a.postcode, address: a.display })}
            >
              <span>{a.display}</span>
              <span aria-hidden>→</span>
            </button>
          ))}
        </div>
        <p className="k-account-row">
          <button className="k-link" onClick={() => setStep({ name: 'typed' })}>My address isn&rsquo;t listed</button>
          <button className="k-link" onClick={() => setStep({ name: 'postcode' })}>← Different postcode</button>
        </p>
      </div>
    );
  }

  if (step.name === 'typed') {
    return (
      <form
        className="k-picker k-picker-typed"
        onSubmit={e => {
          e.preventDefault();
          void finish({ source: 'typed', postcode, address: line });
        }}
      >
        {step.reason && <p className="k-note">{step.reason}</p>}
        <label className="k-label" htmlFor="typed-address">Your address</label>
        <input
          id="typed-address"
          className="k-input"
          value={line}
          onChange={e => setLine(e.target.value)}
          placeholder="House number and street, town"
          autoComplete="street-address"
          required
          minLength={3}
          maxLength={300}
        />
        <label className="k-label" htmlFor="typed-postcode">Postcode</label>
        <input
          id="typed-postcode"
          className="k-input"
          value={postcode}
          onChange={e => setPostcode(e.target.value.toUpperCase())}
          autoComplete="postal-code"
          required
        />
        <p className="k-hint">We can only show bin days for addresses picked from the council&rsquo;s list. A typed address is saved for when that changes.</p>
        {error && <p className="k-form-error" role="alert">{error}</p>}
        <p className="k-account-row">
          <button type="submit" className="k-btn">Save my address</button>
          <button type="button" className="k-link" onClick={() => setStep({ name: 'postcode' })}>← Back</button>
        </p>
      </form>
    );
  }

  return (
    <form onSubmit={lookUp} className="k-picker">
      <label className="k-label" htmlFor="signup-postcode">Your postcode</label>
      <div className="k-search-row">
        <input
          id="signup-postcode"
          className="k-input"
          value={postcode}
          onChange={e => setPostcode(e.target.value.toUpperCase())}
          placeholder="e.g. SW1A 1AA"
          autoComplete="postal-code"
          autoCapitalize="characters"
          spellCheck={false}
          required
        />
        <button type="submit" className="k-btn" disabled={step.name === 'looking'}>
          {step.name === 'looking' ? 'Looking…' : 'Find my address'}
        </button>
      </div>
      {error && <p className="k-form-error" role="alert">{error}</p>}
    </form>
  );
}
