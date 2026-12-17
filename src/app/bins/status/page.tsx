import Link from 'next/link';
import type { BinCouncil } from '@/lib/bins/types';
import { getCouncilStatus, type PublicCouncil } from '@/lib/bins/status';

// Read on request: the old hourly static page fetched its own public API,
// which fails at build time and behind the bot checkpoint, then cached an
// empty table for an hour.
export const dynamic = 'force-dynamic';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const COUNTRY_FLAG: Record<string, string> = {
  wales:            '🏴󠁧󠁢󠁷󠁬󠁳󠁿',
  england:          '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
  scotland:         '🏴󠁧󠁢󠁳󠁣󠁴󠁿',
  northern_ireland: '🇬🇧',
};

const ADAPTER_LABEL: Record<string, string> = {
  playwright: 'Playwright',
  bartec:     'Bartec API',
  whitespace: 'Whitespace API',
  ical:       'iCal',
  custom:     'Custom',
  planned:    'Planned',
};

const STATUS_CONFIG: Record<string, { badge: string; bg: string; fg: string }> = {
  live:    { badge: '🟢 Live',    bg: '#dcfce7', fg: '#14532d' },
  stale:   { badge: '🟡 Stale',   bg: '#fef3c7', fg: '#78350f' },
  error:   { badge: '🔴 Error',   bg: '#fee2e2', fg: '#7f1d1d' },
  planned: { badge: '⚪ Planned', bg: '#f1f5f9', fg: '#475569' },
};

const COUNTRY_ORDER: BinCouncil['country'][] = ['wales', 'england', 'scotland', 'northern_ireland'];

function relativeTime(iso: string | null): string {
  if (!iso) return 'Never';
  const diffMs = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours < 1) return 'less than an hour ago';
  if (hours === 1) return '1 hour ago';
  if (hours < 24) return `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

function countryLabel(country: BinCouncil['country']): string {
  const labels: Record<BinCouncil['country'], string> = {
    wales:            'Wales',
    england:          'England',
    scotland:         'Scotland',
    northern_ireland: 'Northern Ireland',
  };
  return labels[country];
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function BinsStatusPage() {
  let councils: PublicCouncil[] = [];
  let loadFailed = false;

  try {
    councils = (await getCouncilStatus()).councils;
  } catch (err) {
    console.error('[bins/status page]', err instanceof Error ? err.message : err);
    loadFailed = true;
  }

  // Grouped by country
  const byCountry = new Map<BinCouncil['country'], PublicCouncil[]>();
  for (const c of councils) {
    if (!byCountry.has(c.country)) byCountry.set(c.country, []);
    byCountry.get(c.country)!.push(c);
  }
  // Sort each group: live first, then planned, then by name
  for (const [, rows] of byCountry) {
    rows.sort((a, b) => {
      const order: Record<BinCouncil['scrape_status'], number> = { live: 0, stale: 1, error: 2, planned: 3 };
      if (order[a.scrape_status] !== order[b.scrape_status]) return order[a.scrape_status] - order[b.scrape_status];
      return a.name.localeCompare(b.name);
    });
  }

  const live    = councils.filter(c => c.scrape_status === 'live').length;
  const planned = councils.filter(c => c.scrape_status === 'planned').length;
  const total   = councils.length;

  const countriesPresent = COUNTRY_ORDER.filter(c => byCountry.has(c));

  return (
    <div style={{ minHeight: '100vh', background: 'var(--parchment)' }}>
      {/* Hero */}
      <section style={{ background: 'var(--forest)', padding: '4rem 2rem 2.5rem' }}>
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
          <p style={{ fontSize: '0.75rem', fontWeight: 500, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'rgba(248,246,241,0.5)', marginBottom: '1rem' }}>
            Bin collection
          </p>
          <h1 style={{ fontFamily: 'Instrument Serif, Georgia, serif', fontSize: 'clamp(2rem,4vw,3rem)', lineHeight: 1.1, letterSpacing: '-0.02em', color: 'var(--parchment)', margin: '0 0 1rem', fontWeight: 400 }}>
            Coverage
          </h1>
          <p style={{ fontSize: '0.95rem', color: 'rgba(248,246,241,0.7)', lineHeight: 1.75, margin: '0 0 2rem', fontWeight: 300, maxWidth: '640px' }}>
            Which councils are supported, how data is fetched, and when it was last refreshed.
          </p>

          {/* Stats */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '1.5rem', maxWidth: '480px' }}>
            {[
              { value: live,    label: 'council live' },
              { value: planned, label: 'planned' },
              { value: total,   label: 'total' },
            ].map(s => (
              <div key={s.label}>
                <p style={{ fontFamily: 'Instrument Serif, Georgia, serif', fontSize: '1.85rem', color: 'var(--parchment)', margin: '0 0 0.25rem', fontWeight: 400, lineHeight: 1 }}>
                  {s.value}
                </p>
                <p style={{ fontSize: '0.78rem', color: 'rgba(248,246,241,0.65)', margin: 0, letterSpacing: '0.02em' }}>
                  {s.label}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Tables */}
      <section style={{ maxWidth: '1200px', margin: '0 auto', padding: '2rem 2rem 4rem' }}>
        {loadFailed ? (
          <p role="alert" style={{ color: '#7f1d1d', fontSize: '0.9rem', marginTop: '1rem' }}>
            We couldn’t load council coverage just now. Please try again in a few minutes.
          </p>
        ) : councils.length === 0 ? (
          <p style={{ color: 'var(--ink-muted)', fontStyle: 'italic', fontSize: '0.9rem', marginTop: '1rem' }}>
            No coverage data available yet.
          </p>
        ) : (
          countriesPresent.map(country => {
            const rows = byCountry.get(country)!;
            return (
              <div key={country} style={{ marginTop: '2rem' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem', marginBottom: '0.75rem' }}>
                  <h2 style={{ fontFamily: 'Instrument Serif, Georgia, serif', fontSize: '1.3rem', fontWeight: 500, color: 'var(--ink)', margin: 0 }}>
                    {COUNTRY_FLAG[country]} {countryLabel(country)}
                  </h2>
                  <span style={{ fontSize: '0.65rem', fontWeight: 700, color: 'var(--ink-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {rows.length} council{rows.length !== 1 ? 's' : ''}
                  </span>
                </div>

                <div style={{ overflowX: 'auto', border: '1px solid var(--border)', background: 'white' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                        <th style={th}>Council</th>
                        <th style={th}>Method</th>
                        <th style={th}>Last scraped</th>
                        <th style={th}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(council => {
                        const sc = STATUS_CONFIG[council.scrape_status] ?? STATUS_CONFIG.planned;
                        return (
                          <tr key={council.gss_code} style={{ borderTop: '1px solid #f1f5f9' }}>
                            <td style={td}>
                              <span style={{ fontWeight: 500, color: 'var(--ink)' }}>{council.name}</span>
                              {council.notes && (
                                <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.15rem' }}>
                                  {council.notes}
                                </div>
                              )}
                            </td>
                            <td style={td}>
                              <code style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.75rem', background: '#f1f5f9', padding: '0.1rem 0.35rem' }}>
                                {ADAPTER_LABEL[council.adapter_type] ?? council.adapter_type}
                              </code>
                            </td>
                            <td style={{ ...td, color: '#64748b', whiteSpace: 'nowrap' }}>
                              {relativeTime(council.last_scraped)}
                            </td>
                            <td style={td}>
                              <span style={{ background: sc.bg, color: sc.fg, padding: '0.1rem 0.45rem', fontSize: '0.66rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                {sc.badge}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })
        )}

        {/* Footer note + cross-section nav */}
        <p style={{ marginTop: '3rem', fontSize: '0.82rem', color: 'var(--ink-muted)', borderTop: '1px solid var(--border)', paddingTop: '1.5rem' }}>
          Schedules are cached for 7 days. Data is refreshed nightly.
        </p>
        <p style={{ marginTop: '0.5rem', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
          <Link href="/bins" style={{ color: 'var(--forest, #2C4A3E)', textDecoration: 'none', fontWeight: 500 }}>Look up a postcode</Link>
        </p>
      </section>
    </div>
  );
}

const th: React.CSSProperties = {
  padding: '0.55rem 0.75rem',
  fontSize: '0.7rem',
  fontWeight: 700,
  color: '#475569',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  borderBottom: '1px solid #e2e8f0',
  whiteSpace: 'nowrap',
};

const td: React.CSSProperties = {
  padding: '0.6rem 0.75rem',
  verticalAlign: 'top',
  color: 'var(--ink)',
};
