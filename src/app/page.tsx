'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { BinAddress, BinSchedule } from '@/lib/bins/types';
import { fetchSchedule, findAddresses, type FriendlyError } from '@/lib/bins/client';
import {
  collectionStatus,
  daysBetween,
  formatCollectionDate,
  londonDateKey,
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
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  if (status === 'today-before-cutoff') {
    return pick([
      `Wheelies out — ${types} day, and you very nearly forgot.`,
      `Right then. ${cap(types)}. Out by 7, please and thank you.`,
      `Today's the day. Drag the ${types} kerbside before the lorry comes.`,
    ], seed);
  }
  if (status === 'today-after-cutoff') {
    return `It's ${types} day and gone 7am, so you may have left it too late. Put it out now and hope the lorry's running behind, or check your council's missed-collection advice.`;
  }
  if (status === 'tomorrow') {
    return pick([
      `Tomorrow. Set the ${types} out tonight if you've a memory like mine.`,
      `Bin eve. ${cap(types)} go out before bed — you'll thank yourself at 6am.`,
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

// ─── Bits of drawing ──────────────────────────────────────────────────────────

// Darken a hex colour for the lid and wheel so each bin reads as a solid object.
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 - amount))));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function WheelieBin({ colour, size = 48, label }: { colour: string; size?: number; label?: string }) {
  const lid = shade(colour, 0.25);
  const light = colour.toLowerCase() === '#e5e7eb';
  return (
    <svg
      className="k-bin"
      width={size}
      height={size * 1.25}
      viewBox="0 0 40 50"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <rect x="4" y="5" width="32" height="6" rx="2" fill={lid} />
      <rect x="15" y="2.5" width="10" height="3" rx="1.5" fill={lid} />
      <path d="M6 11h28l-2.6 31H8.6z" fill={colour} stroke={light ? '#9ca3af' : 'none'} strokeWidth="1" />
      <path d="M11 16h2l-.9 20h-2z M27 16h2l.9 20h-2z" fill="rgba(255,255,255,0.14)" />
      <circle cx="11" cy="44.5" r="3.5" fill="#262626" />
      <circle cx="11" cy="44.5" r="1.3" fill="#8a8a8a" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateParts(key: string): { day: number; month: string; weekday: string } {
  const [, m, d] = key.split('-').map(Number);
  return { day: d, month: MONTHS[m - 1], weekday: formatCollectionDate(key).split(' ')[0] };
}

function inDays(n: number): string {
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n < 14) return `in ${n} days`;
  const weeks = Math.round(n / 7);
  return `in ${weeks} weeks`;
}

// ─── Loading ──────────────────────────────────────────────────────────────────

function Loading({ sublabel }: { sublabel?: string }) {
  const quip = useRotatingQuip(true);
  return (
    <div className="k-card k-loading" role="status" aria-live="polite">
      <WheelieBin colour="#2C4A3E" size={44} />
      <p key={quip}>{quip}</p>
      {sublabel && <small>{sublabel}</small>}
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

  const showSteps = stage.name === 'input';

  return (
    <div className="k-page">

      {/* Hero */}
      <header className={`k-hero${stage.name === 'input' ? '' : ' k-hero--compact'}`}>
        <div className="k-hero-inner">
          <p className="k-eyebrow"><span className="k-eyebrow-dot" aria-hidden /> UK bin collection days</p>
          <h1 className="k-title">Which bin goes out <em>this week?</em></h1>
          <p className="k-lede">
            Pop your postcode in. We&rsquo;ll tell you which wheelie goes out, and whether you&rsquo;ve left it too late.
          </p>
        </div>
        <div className="k-kerb" aria-hidden>
          <WheelieBin colour={COLOUR_SWATCH.black} size={56} />
          <WheelieBin colour={COLOUR_SWATCH.blue} size={64} />
          <WheelieBin colour={COLOUR_SWATCH.brown} size={58} />
          <WheelieBin colour={COLOUR_SWATCH.green} size={36} />
        </div>
      </header>

      <main className="k-main">

        {/* Stage: input */}
        {stage.name === 'input' && (
          <form onSubmit={handlePostcodeSubmit} className="k-card k-search">
            <label className="k-label" htmlFor="postcode">Your postcode</label>
            <div className="k-search-row">
              <input
                id="postcode"
                className="k-input"
                type="text"
                value={postcode}
                onChange={e => setPostcode(e.target.value.toUpperCase())}
                placeholder="e.g. SW1A 1AA"
                required
                autoComplete="postal-code"
                autoCapitalize="characters"
                spellCheck={false}
              />
              <button type="submit" className="k-btn">
                Find my bins <span aria-hidden>→</span>
              </button>
            </div>
            <p className="k-hint">Use the full postcode, space or no space. We&rsquo;ll ask your council for the rest.</p>
          </form>
        )}

        {showSteps && (
          <ol className="k-steps">
            <li><b>1</b>Type your postcode and we&rsquo;ll find your council.</li>
            <li><b>2</b>Pick your address from the council&rsquo;s list.</li>
            <li><b>3</b>See what&rsquo;s due, and when to drag it out.</li>
          </ol>
        )}

        {showSteps && (
          <Link href="/mcp" className="k-agent">
            <span className="k-agent-icon" aria-hidden>✦</span>
            <span className="k-agent-text">
              <b>Add to my agent</b>
              <small>Ask Claude, ChatGPT or your own assistant when the bins go out.</small>
            </span>
            <span className="k-agent-arrow" aria-hidden>→</span>
          </Link>
        )}

        {/* Stage: loading */}
        {stage.name === 'loading' && <Loading />}

        {/* Stage: unsupported */}
        {stage.name === 'unsupported' && (
          <div className="k-card k-message">
            <h2>Not covered yet</h2>
            <p><strong>{stage.councilName}</strong> isn&rsquo;t supported yet. We&rsquo;re adding more councils soon.</p>
            <button onClick={reset} className="k-link">← Try another postcode</button>
          </div>
        )}

        {/* Stage: postcode found, but the council lists no addresses */}
        {stage.name === 'no-addresses' && (
          <div className="k-card k-message">
            <h2>No addresses found</h2>
            <p><strong>{stage.councilName}</strong> has no addresses listed for {stage.postcode}. Check the postcode, or try your council&rsquo;s website.</p>
            <button onClick={reset} className="k-link">← Try another postcode</button>
          </div>
        )}

        {/* Stage: address list */}
        {stage.name === 'addresses' && (
          <div>
            <h2 className="k-section-title">
              Which one&rsquo;s yours?
              <small>{stage.addresses.length} address{stage.addresses.length !== 1 ? 'es' : ''} in {stage.postcode}</small>
            </h2>
            <div className="k-card k-addresses">
              {stage.addresses.map(addr => (
                <button
                  key={addr.uprn}
                  className="k-address"
                  onClick={() => handleAddressSelect(addr, stage.gssCode)}
                >
                  <span>{addr.display}</span>
                  <span aria-hidden>→</span>
                </button>
              ))}
            </div>
            <button onClick={reset} className="k-link">← Try another postcode</button>
          </div>
        )}

        {/* Stage: schedule loading */}
        {stage.name === 'schedule-loading' && <Loading sublabel={stage.address} />}

        {/* Stage: schedule */}
        {stage.name === 'schedule' && (() => {
          const { data } = stage;
          // Only today-and-later London days: a cached schedule must never
          // lead with a collection that has already happened.
          const days = upcomingCollectionDays(data.collections, now);
          const first = days[0];
          const rest = days.slice(1);
          const today = londonDateKey(now);
          const firstStatus = first ? collectionStatus(first.dateKey, now) : null;
          const firstBinTypes = first ? first.collections.map(c => c.bin_type) : [];
          const punchline = first && firstStatus ? punchlineFor(firstStatus, firstBinTypes, first.dateKey) : null;
          const isToday = firstStatus === 'today-before-cutoff' || firstStatus === 'today-after-cutoff';
          const firstDiff = first ? daysBetween(today, first.dateKey) : 0;
          const tone =
            firstStatus === 'today-after-cutoff' ? 'late'
              : firstStatus === 'today-before-cutoff' ? 'today'
                : firstStatus === 'tomorrow' ? 'tomorrow'
                  : 'upcoming';
          const firstParts = first ? dateParts(first.dateKey) : null;
          const bigWhen = !first ? '' : isToday ? 'Today' : firstStatus === 'tomorrow' ? 'Tomorrow'
            : firstDiff < 7 ? firstParts!.weekday : `${firstParts!.day} ${firstParts!.month}`;

          return (
            <div>
              {/* Where */}
              <div className="k-where">
                <span className="k-where-pin"><PinIcon /></span>
                <div>
                  <p className="k-council">{data.council}</p>
                  <p className="k-address-line">{data.address}</p>
                </div>
              </div>

              {/* Stale fallback: council failed, showing an older copy */}
              {data.stale && (
                <div role="alert" className="k-stale">
                  <span aria-hidden>⚠️</span>
                  <p>
                    We couldn&rsquo;t reach {data.council} just now, so these dates are from {relativeTime(data.cached_at, now)}. They may have changed, especially around bank holidays. Check the council&rsquo;s website before you put bins out.
                  </p>
                </div>
              )}

              {!first ? (
                <div className="k-card k-message">
                  <h2>Nothing on the rota</h2>
                  <p>No upcoming collections found for this address. Check your council&rsquo;s website to be sure.</p>
                </div>
              ) : (
                <section className="k-next" data-tone={tone} aria-label="Next collection">
                  <div className="k-next-top">
                    <div>
                      <span className="k-next-label">
                        {isToday ? 'Collection day' : firstDiff <= 1 ? 'Next collection' : `Next collection · ${inDays(firstDiff)}`}
                      </span>
                      <p className="k-next-when">{bigWhen}</p>
                      <p className="k-next-date">{formatCollectionDate(first.dateKey)}</p>
                    </div>
                    <div className="k-next-bins">
                      {first.collections.map((c, idx) => (
                        <div className="k-next-bin" key={idx}>
                          <WheelieBin colour={swatchColor(c.colour, c.bin_type)} size={first.collections.length > 2 ? 40 : 52} />
                          <span>{BIN_LABEL[c.bin_type] ?? c.bin_type}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {punchline && <p className="k-next-line">{punchline}</p>}
                  {(isToday || firstStatus === 'tomorrow') && <p className="k-next-note">{CUTOFF_NOTE}</p>}
                </section>
              )}

              {rest.length > 0 && (
                <>
                  <h2 className="k-section-title">Coming up</h2>
                  <ul className="k-upcoming">
                    {rest.map(({ dateKey, collections: bins }, i) => {
                      const parts = dateParts(dateKey);
                      return (
                        <li key={dateKey} className="k-card k-day" style={{ animationDelay: `${(i + 1) * 60}ms` }}>
                          <div className="k-cal" aria-hidden>
                            <span>{parts.month}</span>
                            <b>{parts.day}</b>
                          </div>
                          <div className="k-day-body">
                            <p className="k-day-name">
                              {formatCollectionDate(dateKey)}
                              <small>{inDays(daysBetween(today, dateKey))}</small>
                            </p>
                            <div className="k-chips">
                              {bins.map((c, idx) => (
                                <span className="k-chip" key={idx}>
                                  <WheelieBin colour={swatchColor(c.colour, c.bin_type)} size={14} />
                                  {BIN_LABEL[c.bin_type] ?? c.bin_type}
                                  {c.frequency !== 'unknown' && <em>{c.frequency}</em>}
                                </span>
                              ))}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}

              <div className="k-result-foot">
                <span>Checked with the council {relativeTime(data.cached_at, now)}</span>
                <button onClick={reset} className="k-link">← New search</button>
              </div>
            </div>
          );
        })()}

        {/* Stage: error */}
        {stage.name === 'error' && (
          <div className="k-card k-message">
            <h2>{stage.error.title}</h2>
            <p>{stage.error.detail}</p>
            <button onClick={reset} className="k-link">← Try again</button>
          </div>
        )}

      </main>

      <footer className="k-footer">
        <span>Dates come straight from your council. Bank holidays can shuffle them.</span>
        <span className="k-footer-links">
          <Link href="/mcp" className="k-link">Add to my agent</Link>
          <Link href="/status" className="k-link">Which councils work? →</Link>
        </span>
      </footer>
    </div>
  );
}
