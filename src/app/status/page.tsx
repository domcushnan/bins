import Link from 'next/link';
import WheelieBin from '@/components/WheelieBin';
import BinLorry from '@/components/BinLorry';
import TipLink from '@/components/TipLink';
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

const STATUS_CONFIG: Record<string, { label: string; tone: string }> = {
  live:    { label: 'Working',     tone: 'live' },
  stale:   { label: 'Out of date', tone: 'stale' },
  error:   { label: 'Not working', tone: 'error' },
  planned: { label: 'Coming soon', tone: 'planned' },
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
    console.error('[status page]', err instanceof Error ? err.message : err);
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

  const count = (st: BinCouncil['scrape_status']) => councils.filter(c => c.scrape_status === st).length;
  const live    = count('live');
  const stale   = count('stale');
  const broken  = count('error');
  const planned = count('planned');
  const total   = councils.length;
  const pct = (n: number) => (total ? (n / total) * 100 : 0);

  const countriesPresent = COUNTRY_ORDER.filter(c => byCountry.has(c));

  return (
    <div className="k-page">
      <header className="k-hero">
        <div className="k-hero-inner k-hero-inner--wide">
          <p className="k-eyebrow"><span className="k-eyebrow-dot" aria-hidden /> Coverage</p>
          <h1 className="k-title">Which councils <em>are working?</em></h1>
          <p className="k-lede">
            Every council we cover, how we get its dates, and when we last checked. Refreshed every night.
          </p>

          {!loadFailed && total > 0 && (
            <div className="s-summary">
              <div className="s-stats">
                {[
                  { value: live,    label: 'working',     tone: 'live' },
                  { value: stale,   label: 'out of date', tone: 'stale' },
                  { value: broken,  label: 'not working', tone: 'error' },
                  { value: planned, label: 'coming soon', tone: 'planned' },
                ].map(st => (
                  <div className="s-stat" key={st.label}>
                    <b>{st.value}</b>
                    <span><i className={`s-dot s-dot--${st.tone}`} aria-hidden />{st.label}</span>
                  </div>
                ))}
              </div>
              <div
                className="s-bar"
                role="img"
                aria-label={`${live} of ${total} councils working`}
              >
                <span className="s-bar-seg s-dot--live" style={{ width: `${pct(live)}%` }} />
                <span className="s-bar-seg s-dot--stale" style={{ width: `${pct(stale)}%` }} />
                <span className="s-bar-seg s-dot--error" style={{ width: `${pct(broken)}%` }} />
                <span className="s-bar-seg s-dot--planned" style={{ width: `${pct(planned)}%` }} />
              </div>
              <p className="s-bar-caption">{live} of {total} councils working right now</p>
            </div>
          )}
        </div>
        <div className="k-kerb k-kerb--wide" aria-hidden>
          <BinLorry />
          <WheelieBin colour="#1a1a1a" size={52} />
          <WheelieBin colour="#1d4ed8" size={60} />
          <WheelieBin colour="#92400e" size={54} />
          <WheelieBin colour="#16a34a" size={34} />
        </div>
      </header>

      <main className="k-main k-main--wide">
        {loadFailed ? (
          <div className="k-card k-message" role="alert">
            <h2>Coverage didn&rsquo;t load</h2>
            <p>We couldn&rsquo;t load council coverage just now. Please try again in a few minutes.</p>
          </div>
        ) : councils.length === 0 ? (
          <div className="k-card k-message">
            <h2>Nothing here yet</h2>
            <p>No coverage data available yet.</p>
          </div>
        ) : (
          <>
            <nav className="s-jump" aria-label="Jump to country">
              {countriesPresent.map(country => (
                <a key={country} href={`#${country}`} className="s-jump-link">
                  {COUNTRY_FLAG[country]} {countryLabel(country)}
                  <small>{byCountry.get(country)!.length}</small>
                </a>
              ))}
            </nav>

            {countriesPresent.map(country => {
              const rows = byCountry.get(country)!;
              const working = rows.filter(r => r.scrape_status === 'live').length;
              return (
                <section key={country} id={country} className="s-country">
                  <h2 className="k-section-title">
                    <span>{COUNTRY_FLAG[country]} {countryLabel(country)}</span>
                    <small>{working} of {rows.length} working</small>
                  </h2>
                  <div className="k-card s-list">
                    <div className="s-row s-row--head" aria-hidden>
                      <span>Council</span>
                      <span>Method</span>
                      <span>Last checked</span>
                      <span>Status</span>
                    </div>
                    <ul>
                      {rows.map(council => {
                        const sc = STATUS_CONFIG[council.scrape_status] ?? STATUS_CONFIG.planned;
                        return (
                          <li key={council.gss_code} className="s-row">
                            <span className="s-name">
                              {council.name}
                              {council.notes && <small>{council.notes}</small>}
                            </span>
                            <span className="s-method">
                              <code>{ADAPTER_LABEL[council.adapter_type] ?? council.adapter_type}</code>
                            </span>
                            <span className="s-when">{relativeTime(council.last_scraped)}</span>
                            <span>
                              <span className={`s-pill s-pill--${sc.tone}`}>
                                <i className={`s-dot s-dot--${sc.tone}`} aria-hidden />{sc.label}
                              </span>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </section>
              );
            })}
          </>
        )}
      </main>

      <footer className="k-footer k-footer--wide">
        <span>Schedules are cached for 7 days. Data is refreshed nightly.</span>
        <span className="k-footer-links">
          <TipLink className="k-link k-tip" />
          <Link href="/" className="k-link">← Look up a postcode</Link>
        </span>
      </footer>
    </div>
  );
}
