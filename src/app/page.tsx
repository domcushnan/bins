'use client';

import { useEffect, useState } from 'react';
import type { BinAddress, BinSchedule } from '@/lib/bins/types';
import { fetchSchedule, findAddresses, type FriendlyError } from '@/lib/bins/client';
import {
  collectionStatus,
  formatCollectionDate,
  upcomingCollectionDays,
  type CollectionStatus,
} from '@/lib/bins/collection-time';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const BIN_LABEL: Record<string, string> = {
  general:   'General waste',
  recycling: 'Recycling',
  garden:    'Garden waste',
  food:      'Food waste',
  glass:     'Glass',
  clinical:  'Clinical waste',
  other:     'Other',
};

const COLOUR_SWATCH: Record<string, string> = {
  black:  '#1a1a1a',
  blue:   '#1d4ed8',
  green:  '#16a34a',
  brown:  '#92400e',
  red:    '#dc2626',
  purple: '#7c3aed',
  grey:   '#6b7280',
  gray:   '#6b7280',
  yellow: '#ca8a04',
  orange: '#ea580c',
  white:  '#e5e7eb',
  silver: '#9ca3af',
};

// Generic fallback colours by bin type, used when the council doesn't specify.
// Most councils use these standard colours, but adapters should override with
// their actual colours where known.
const BIN_TYPE_COLOUR_FALLBACK: Record<string, string> = {
  general:   '#1a1a1a', // black/grey wheelie bin
  recycling: '#1d4ed8', // blue bin (most common)
  garden:    '#92400e', // brown bin
  food:      '#16a34a', // green caddy
  glass:     '#6b7280', // grey/black box
  clinical:  '#ca8a04', // yellow
  other:     '#6b7280',
};

function swatchColor(colour: string, binType?: string): string {
  if (colour && colour !== 'unknown') {
    return COLOUR_SWATCH[colour.toLowerCase()] ?? '#9ca3af';
  }
  return binType ? (BIN_TYPE_COLOUR_FALLBACK[binType] ?? '#9ca3af') : '#9ca3af';
}

// Stable pick so the line doesn't change every time the clock re-renders.
function pick(lines: string[], seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return lines[Math.abs(h) % lines.length];
}

// Cheeky British one-liners surfaced when collection is imminent. Dates are
// London calendar days; 7am is a general guide, not the council's own rule.
function punchlineFor(status: CollectionStatus, binTypes: string[], seed: string): string | null {
  const types = binTypes.map(t => BIN_LABEL[t] ?? t).join(' & ').toLowerCase();
  if (status === 'today-before-cutoff') {
    return pick([
      `Wheelies out — ${types} day, and you very nearly forgot.`,
      `Right then. ${types}. Out by 7, please and thank you.`,
      `Today's the day. Drag the ${types} kerbside before the lorry comes.`,
    ], seed);
  }
  if (status === 'today-after-cutoff') {
    return `It's ${types} day and gone 7am, so you may have left it too late. Put it out now and hope the lorry's running behind, or check your council's missed-collection advice.`;
  }
  if (status === 'tomorrow') {
    return pick([
      `Tomorrow. Set the ${types} out tonight if you've a memory like mine.`,
      `Bin eve. ${types} go out before bed — you'll thank yourself at 6am.`,
      `One sleep till ${types}. You know what to do.`,
    ], seed);
  }
  return null;
}

const CUTOFF_NOTE = 'Most councils ask for bins out by 7am on collection day. Check your council’s own time.';

// Re-render every minute so today/tomorrow and the 7am cut-off stay true
// while the page is left open.
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

// Rotating loading copy — dry, observational, faintly weary.
const LOADING_QUIPS = [
  'Rummaging through the council’s filing cabinet…',
  'Asking the binmen nicely…',
  'Wheeling the data over…',
  'Sorting recyclables from rubbish…',
  'Consulting the rota stuck to the fridge…',
  'Checking which week it is. Bank holidays muddle things…',
];

function useRotatingQuip(active: boolean): string {
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * LOADING_QUIPS.length));
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setIdx(i => (i + 1) % LOADING_QUIPS.length), 1800);
    return () => clearInterval(id);
  }, [active]);
  return LOADING_QUIPS[idx];
}

function relativeTime(iso: string, now: Date): string {
  const diffMs = now.getTime() - new Date(iso).getTime();
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours < 1) return 'just now';
  if (hours === 1) return '1 hour ago';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

// ─── Spinner ──────────────────────────────────────────────────────────────────

function Spinner({ label, sublabel, rotateLabel = false }: { label?: string; sublabel?: string; rotateLabel?: boolean }) {
  const quip = useRotatingQuip(rotateLabel);
  const shown = rotateLabel ? quip : (label ?? 'Loading…');
  return (
    <div style={{ paddingTop: '2.5rem', textAlign: 'center' }}>
      <style>{`
        @keyframes bins-spin { to { transform: rotate(360deg); } }
        @keyframes bins-quip-fade {
          0% { opacity: 0; transform: translateY(4px); }
          15% { opacity: 1; transform: translateY(0); }
          85% { opacity: 1; transform: translateY(0); }
          100% { opacity: 0; transform: translateY(-4px); }
        }
      `}</style>
      <div style={{
        width: '1.5rem', height: '1.5rem',
        border: '2px solid var(--border)',
        borderTopColor: 'var(--forest)',
        borderRadius: '50%',
        animation: 'bins-spin 0.8s linear infinite',
        margin: '0 auto 1rem',
      }} />
      <p
        key={shown}
        style={{
          color: 'var(--ink-muted)',
          fontSize: '0.875rem',
          margin: '0 0 0.35rem',
          animation: rotateLabel ? 'bins-quip-fade 1.8s ease-in-out' : undefined,
        }}
      >
        {shown}
      </p>
      {sublabel && (
        <p style={{ color: 'var(--ink-muted)', fontSize: '0.78rem', margin: 0, opacity: 0.6 }}>{sublabel}</p>
      )}
    </div>
  );
}

// ─── Stage types ──────────────────────────────────────────────────────────────

type Stage =
  | { name: 'input' }
  | { name: 'loading' }
  | { name: 'unsupported'; councilName: string }
  | { name: 'no-addresses'; councilName: string; postcode: string }
  | { name: 'addresses'; gssCode: string; councilName: string; addresses: BinAddress[]; postcode: string }
  | { name: 'schedule-loading'; address: string }
  | { name: 'schedule'; data: BinSchedule }
  | { name: 'error'; error: FriendlyError };

// ─── Component ────────────────────────────────────────────────────────────────

export default function BinsPage() {
  const [stage, setStage] = useState<Stage>({ name: 'input' });
  const [postcode, setPostcode] = useState('');
  const now = useNow();

  async function handlePostcodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = postcode.trim().toUpperCase();
    if (!cleaned) return;

    setStage({ name: 'loading' });

    const result = await findAddresses(cleaned);
    if (result.kind === 'error') setStage({ name: 'error', error: result.error });
    else if (result.kind === 'unsupported') setStage({ name: 'unsupported', councilName: result.councilName });
    else if (result.kind === 'no-addresses') setStage({ name: 'no-addresses', councilName: result.councilName, postcode: cleaned });
    else setStage({ name: 'addresses', gssCode: result.gssCode, councilName: result.councilName, addresses: result.addresses, postcode: cleaned });
  }

  async function handleAddressSelect(address: BinAddress, gssCode: string) {
    setStage({ name: 'schedule-loading', address: address.display });

    const result = await fetchSchedule(gssCode, address);
    if (result.kind === 'error') setStage({ name: 'error', error: result.error });
    else setStage({ name: 'schedule', data: result.schedule });
  }

  function reset() {
    setStage({ name: 'input' });
    setPostcode('');
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--parchment)' }}>

      {/* Hero */}
      <section style={{ background: 'var(--forest)', padding: '5rem 2rem 3rem' }}>
        <div style={{ maxWidth: '680px', margin: '0 auto' }}>
          <p style={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'rgba(248,246,241,0.45)', marginBottom: '1.25rem' }}>
            Local services
          </p>
          <h1 style={{ fontFamily: 'Instrument Serif, Georgia, serif', fontSize: 'clamp(1.9rem,4vw,2.75rem)', lineHeight: 1.1, letterSpacing: '-0.02em', color: 'var(--parchment)', margin: '0 0 0.75rem', fontWeight: 400 }}>
            Bin collection days
          </h1>
          <p style={{ fontSize: '0.9rem', color: 'rgba(248,246,241,0.6)', lineHeight: 1.7, margin: 0 }}>
            Pop your postcode in. We&rsquo;ll tell you which wheelie goes out, and whether you&rsquo;ve left it too late.
          </p>
        </div>
      </section>

      {/* Main content */}
      <section style={{ maxWidth: '680px', margin: '0 auto', padding: '3rem 2rem 5rem' }}>

        {/* Stage: input */}
        {stage.name === 'input' && (
          <form onSubmit={handlePostcodeSubmit}>
            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 600, color: 'var(--ink)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.6rem' }}>
              Postcode
            </label>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <input
                type="text"
                value={postcode}
                onChange={e => setPostcode(e.target.value.toUpperCase())}
                placeholder="e.g. SW1A 1AA"
                required
                autoComplete="postal-code"
                style={{
                  flex: '1 1 200px',
                  padding: '0.75rem 1rem',
                  border: '1px solid var(--border)',
                  background: 'white',
                  fontSize: '1rem',
                  color: 'var(--ink)',
                  fontFamily: 'inherit',
                  outline: 'none',
                  letterSpacing: '0.05em',
                  borderRadius: '2px',
                }}
              />
              <button
                type="submit"
                style={{
                  padding: '0.75rem 1.5rem',
                  background: 'var(--forest)',
                  color: 'var(--parchment)',
                  border: 'none',
                  fontSize: '0.875rem',
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                  fontWeight: 500,
                  borderRadius: '2px',
                }}
              >
                Find my bins
              </button>
            </div>
          </form>
        )}

        {/* Stage: loading */}
        {stage.name === 'loading' && <Spinner rotateLabel />}

        {/* Stage: unsupported */}
        {stage.name === 'unsupported' && (
          <div>
            <p style={{ color: 'var(--ink)', fontSize: '0.95rem', lineHeight: 1.7, marginBottom: '1.5rem' }}>
              <strong>{stage.councilName}</strong> isn&rsquo;t supported yet. We&rsquo;re adding more councils soon.
            </p>
            <button onClick={reset} style={backBtnStyle}>← Try another postcode</button>
          </div>
        )}

        {/* Stage: postcode found, but the council lists no addresses */}
        {stage.name === 'no-addresses' && (
          <div>
            <p style={{ color: 'var(--ink)', fontSize: '0.95rem', lineHeight: 1.7, marginBottom: '1.5rem' }}>
              <strong>{stage.councilName}</strong> has no addresses listed for {stage.postcode}. Check the postcode, or try your council&rsquo;s website.
            </p>
            <button onClick={reset} style={backBtnStyle}>← Try another postcode</button>
          </div>
        )}

        {/* Stage: address list */}
        {stage.name === 'addresses' && (
          <div>
            <p style={{ fontSize: '0.72rem', color: 'var(--ink-muted)', marginBottom: '1rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              {stage.addresses.length} address{stage.addresses.length !== 1 ? 'es' : ''} · {stage.postcode}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '2rem' }}>
              {stage.addresses.map(addr => (
                <button
                  key={addr.uprn}
                  onClick={() => handleAddressSelect(addr, stage.gssCode)}
                  style={addressBtnStyle}
                  onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--forest)'; e.currentTarget.style.background = '#fafaf8'; }}
                  onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.background = 'white'; }}
                >
                  {addr.display}
                </button>
              ))}
            </div>
            <button onClick={reset} style={backBtnStyle}>← Try another postcode</button>
          </div>
        )}

        {/* Stage: schedule loading */}
        {stage.name === 'schedule-loading' && <Spinner rotateLabel sublabel={stage.address} />}

        {/* Stage: schedule */}
        {stage.name === 'schedule' && (() => {
          const { data } = stage;
          // Only today-and-later London days: a cached schedule must never
          // lead with a collection that has already happened.
          const days = upcomingCollectionDays(data.collections, now);
          const first = days[0];
          const firstStatus = first ? collectionStatus(first.dateKey, now) : null;
          const firstBinTypes = first ? first.collections.map(c => c.bin_type) : [];
          const punchline = first && firstStatus ? punchlineFor(firstStatus, firstBinTypes, first.dateKey) : null;
          const isToday = firstStatus === 'today-before-cutoff' || firstStatus === 'today-after-cutoff';

          return (
            <div>
              <style>{`
                @keyframes bins-row-in {
                  from { opacity: 0; transform: translateY(6px); }
                  to { opacity: 1; transform: translateY(0); }
                }
                @keyframes bins-wobble {
                  0%, 100% { transform: rotate(0deg); }
                  20% { transform: rotate(-12deg); }
                  40% { transform: rotate(10deg); }
                  60% { transform: rotate(-6deg); }
                  80% { transform: rotate(4deg); }
                }
                @keyframes bins-badge-pulse {
                  0%, 100% { box-shadow: 0 0 0 0 rgba(220,38,38,0.45); }
                  50% { box-shadow: 0 0 0 6px rgba(220,38,38,0); }
                }
              `}</style>

              {/* Address header */}
              <div style={{ marginBottom: '1.5rem' }}>
                <p style={{ fontSize: '0.72rem', color: 'var(--ink-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 0.3rem' }}>
                  {data.council}
                </p>
                <p style={{ fontSize: '0.95rem', color: 'var(--ink)', margin: 0, lineHeight: 1.4 }}>
                  {data.address}
                </p>
              </div>

              {/* Stale fallback: council failed, showing an older copy */}
              {data.stale && (
                <div
                  role="alert"
                  style={{
                    marginBottom: '1.5rem',
                    padding: '0.9rem 1rem',
                    background: 'rgba(202,138,4,0.08)',
                    borderLeft: '3px solid #ca8a04',
                    borderRadius: '2px',
                  }}
                >
                  <p style={{ fontSize: '0.9rem', color: 'var(--ink)', margin: 0, lineHeight: 1.55 }}>
                    We couldn&rsquo;t reach {data.council} just now, so these dates are from {relativeTime(data.cached_at, now)}. They may have changed, especially around bank holidays. Check the council&rsquo;s website before you put bins out.
                  </p>
                </div>
              )}

              {/* Punchline banner for today/tomorrow */}
              {punchline && (
                <div
                  style={{
                    marginBottom: '1.75rem',
                    padding: '0.9rem 1rem',
                    background: isToday ? 'rgba(220,38,38,0.06)' : 'rgba(26,71,42,0.05)',
                    borderLeft: `3px solid ${isToday ? '#dc2626' : 'var(--forest)'}`,
                    borderRadius: '2px',
                    animation: 'bins-row-in 0.4s ease-out',
                  }}
                >
                  <p style={{ fontSize: '0.9rem', color: 'var(--ink)', margin: 0, lineHeight: 1.55, fontStyle: 'italic' }}>
                    {punchline}
                  </p>
                  {(isToday || firstStatus === 'tomorrow') && (
                    <p style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', margin: '0.4rem 0 0', lineHeight: 1.5 }}>
                      {CUTOFF_NOTE}
                    </p>
                  )}
                </div>
              )}

              {days.length === 0 ? (
                <p style={{ color: 'var(--ink-muted)', fontSize: '0.9rem', lineHeight: 1.6 }}>
                  No upcoming collections found for this address. Check your council&rsquo;s website to be sure.
                </p>
              ) : (
                <div style={{ marginBottom: '2rem' }}>
                  {days.map(({ dateKey, collections: bins }, dateIdx) => {
                    const isFirst = dateIdx === 0;
                    const status = isFirst ? firstStatus : null;
                    const isUrgent = status === 'today-before-cutoff' || status === 'today-after-cutoff';
                    const badgeLabel = isUrgent ? 'Today' : status === 'tomorrow' ? 'Tomorrow' : isFirst ? 'Next' : null;

                    return (
                      <div
                        key={dateKey}
                        style={{
                          marginBottom: '0.25rem',
                          opacity: 0,
                          animation: `bins-row-in 0.35s ease-out ${dateIdx * 60}ms forwards`,
                        }}
                      >
                        {/* Date header */}
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.75rem',
                          padding: '0.6rem 0 0.4rem',
                          borderBottom: '1px solid var(--border)',
                          marginBottom: '0.1rem',
                        }}>
                          <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--ink)' }}>
                            {formatCollectionDate(dateKey)}
                          </span>
                          {badgeLabel && (
                            <span style={{
                              fontSize: '0.65rem',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              letterSpacing: '0.08em',
                              color: isUrgent ? '#dc2626' : 'var(--forest)',
                              border: `1px solid ${isUrgent ? '#dc2626' : 'var(--forest)'}`,
                              background: isUrgent ? 'rgba(220,38,38,0.06)' : 'transparent',
                              padding: '0.15rem 0.5rem',
                              borderRadius: '2px',
                              lineHeight: 1,
                              animation: isUrgent ? 'bins-badge-pulse 1.6s ease-in-out infinite' : undefined,
                            }}>
                              {badgeLabel}
                            </span>
                          )}
                        </div>

                        {/* Bins for this date */}
                        {bins.map((c, idx) => (
                          <div
                            key={idx}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.875rem',
                              padding: '0.65rem 0.25rem',
                              borderBottom: '1px solid rgba(0,0,0,0.04)',
                            }}
                          >
                            {/* Colour swatch — wobbles excitedly when it's collection day */}
                            <div
                              aria-label={c.colour}
                              style={{
                                width: '0.875rem',
                                height: '0.875rem',
                                background: swatchColor(c.colour, c.bin_type),
                                border: c.colour === 'white' ? '1px solid var(--border)' : 'none',
                                borderRadius: '50%',
                                flexShrink: 0,
                                transformOrigin: '50% 100%',
                                animation: isUrgent ? `bins-wobble 1.4s ease-in-out ${idx * 200}ms infinite` : undefined,
                              }}
                            />
                            {/* Label */}
                            <span style={{ fontSize: '0.9rem', color: 'var(--ink)', flex: 1 }}>
                              {BIN_LABEL[c.bin_type] ?? c.bin_type}
                            </span>
                            {/* Frequency */}
                            <span style={{ fontSize: '0.72rem', color: 'var(--ink-muted)', fontWeight: 500 }}>
                              {c.frequency !== 'unknown' ? c.frequency : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Footer */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', paddingTop: '0.5rem' }}>
                <p style={{ fontSize: '0.72rem', color: 'var(--ink-muted)', margin: 0 }}>
                  Checked with the council {relativeTime(data.cached_at, now)} · {data.council}
                </p>
                <button onClick={reset} style={backBtnStyle}>← New search</button>
              </div>
            </div>
          );
        })()}

        {/* Stage: error */}
        {stage.name === 'error' && (
          <div>
            <p style={{ color: 'var(--ink)', fontSize: '0.95rem', marginBottom: '0.5rem' }}>
              {stage.error.title}
            </p>
            <p style={{ color: 'var(--ink-muted)', fontSize: '0.85rem', marginBottom: '1.5rem', lineHeight: 1.6 }}>
              {stage.error.detail}
            </p>
            <button onClick={reset} style={backBtnStyle}>← Try again</button>
          </div>
        )}

      </section>
    </div>
  );
}

const backBtnStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  padding: 0,
  color: 'var(--forest)',
  fontSize: '0.85rem',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontWeight: 500,
};

const addressBtnStyle: React.CSSProperties = {
  padding: '0.8rem 1rem',
  border: '1px solid var(--border)',
  background: 'white',
  textAlign: 'left',
  fontSize: '0.875rem',
  color: 'var(--ink)',
  cursor: 'pointer',
  fontFamily: 'inherit',
  lineHeight: 1.5,
  borderRadius: '2px',
  transition: 'border-color 0.15s, background 0.15s',
  width: '100%',
};
