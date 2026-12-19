/**
 * Public collection dashboards (High Peak, Staffordshire Moorlands, Portsmouth).
 *
 * The /PublicDashboard page is an ASP.NET Razor Pages form, rendered on the
 * server. Plain requests follow the same steps as the page:
 *
 *   1. GET  /PublicDashboard                         → antiforgery token + cookies
 *   2. POST /PublicDashboard?handler=SearchPostcode  → 302 back to the dashboard,
 *      which now embeds the premises dropdown data as JSON (UPRN, Premises)
 *   3. POST /PublicDashboard?handler=SelectPrem      → the dashboard with the
 *      collection calendar's events embedded as JSON (a few months either side)
 *
 * The selection lives only in the anonymous session; nothing is saved on the
 * council side.
 */
import {
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { londonToday } from './_devon-address-finder';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';

const types: Record<string, BinCollection['bin_type']> = {
  Food: 'food', Rubbish: 'general', Garden: 'garden', Recycling: 'recycling',
  FOOD: 'food', RECYCLING: 'recycling', REFUSE: 'general', GARDEN: 'garden',
};

// Read the local day in the public appointment label without converting midnight
// to UTC. Adjacent months can contain the same week.
export function peakDates(labels: string[], now = new Date()) {
  const today = londonToday(now);
  const rows: BinCollection[] = [];
  for (const label of labels) {
    const m = /^(\w+) Begin From \w+, (\w+) (\d{1,2}), (\d{4}) at /.exec(label);
    if (!m || !Object.hasOwn(types, m[1])) continue;
    const date = parseUkDate([m[3], m[2], m[4]].join(' '), now);
    if (date && date >= today) rows.push({
      date, bin_type: types[m[1]], notes: m[1], colour: 'unknown', frequency: 'unknown',
    });
  }
  return dedupeCollections(rows).sort((a, b) => a.date.localeCompare(b.date));
}

export interface PeakEvent {
  Subject?: string;
  StartTime?: string;
  Status?: string;
}

/** Calendar events embedded in the dashboard. StartTime is local, e.g. 2026-12-30T00:00:00. */
export function peakEventDates(events: PeakEvent[], now = new Date()) {
  const today = londonToday(now);
  const rows: BinCollection[] = [];
  for (const e of events) {
    const subject = e.Subject?.trim() ?? '';
    const date = /^(\d{4}-\d{2}-\d{2})/.exec(e.StartTime ?? '')?.[1];
    if (!date || date < today || !Object.hasOwn(types, subject)) continue;
    if (/cancel/i.test(e.Status ?? '')) continue;
    rows.push({ date, bin_type: types[subject], notes: subject, colour: 'unknown', frequency: 'unknown' });
  }
  return dedupeCollections(rows).sort((a, b) => a.date.localeCompare(b.date));
}

/** The JSON array passed to the Syncfusion widget that follows `marker` in the page. */
export function embeddedArray(html: string, marker: string, after: string): unknown[] | null {
  const at = html.indexOf(marker);
  if (at < 0) return null;
  const re = new RegExp('isJson\\((\\[[\\s\\S]*?\\])\\),\\s*"' + after + '"');
  const m = re.exec(html.slice(at));
  if (!m) return null;
  try {
    const parsed: unknown = JSON.parse(m[1]);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Premises dropdown rows from the dashboard after a postcode search. */
export function peakPremises(html: string, postcode: string): BinAddress[] {
  const rows = embeddedArray(html, 'ejs.dropdowns.DropDownList', 'debounceDelay') ?? [];
  const out: BinAddress[] = [];
  for (const row of rows as Array<{ UPRN?: unknown; Premises?: unknown }>) {
    const n = Number(row.UPRN);
    const uprn = Number.isFinite(n) ? String(Math.trunc(n)) : '';
    const display = typeof row.Premises === 'string' ? row.Premises.trim().replace(/\s+/g, ' ') : '';
    if (/^\d{5,12}$/.test(uprn) && display && !out.some(a => a.uprn === uprn)) {
      out.push({ uprn, display, postcode });
    }
  }
  return out;
}

/** Collection calendar events from the dashboard after a premises is selected. */
export function peakEvents(html: string): PeakEvent[] {
  return (embeddedArray(html, 'ejs.schedule.Schedule', 'minimumEventDuration') ?? []) as PeakEvent[];
}

export const tokenOf = (html: string) =>
  /name="__RequestVerificationToken" type="hidden" value="([^"]+)"/.exec(html)?.[1] ?? null;

/** One anonymous dashboard session: keeps its cookies and follows redirects itself. */
export class DashboardSession {
  private static resume = new Map<string,number>();

  private checkPause() {
    if ((DashboardSession.resume.get(this.origin) ?? 0)>Date.now()) throw new Error('Dashboard busy');
  }

  private jar = new Map<string, string>();
  constructor(private origin: string, private tag: string) {}

  private keep(res: Response) {
    const hint = res.headers.get('retry-after');
    if (hint || res.status===429 || res.status===503) {
      const until = hint && /^\d+$/.test(hint) ? Date.now()+Number(hint)*1000 : Date.parse(hint ?? '');
      DashboardSession.resume.set(this.origin, Math.max(DashboardSession.resume.get(this.origin) ?? 0, until || 0, Date.now()+60000));
    }
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const kv = c.split(';')[0];
      const i = kv.indexOf('=');
      if (i > 0) this.jar.set(kv.slice(0, i).trim(), kv.slice(i + 1));
    }
  }

  private headers(extra: Record<string, string> = {}) {
    const cookie = [...this.jar].map(([k, v]) => k + '=' + v).join('; ');
    return { Accept: 'text/html', ...(cookie ? { Cookie: cookie } : {}), ...extra };
  }

  async get(path: string): Promise<string> {
    let url = new URL(path, this.origin).toString();
    for (let hop = 0; hop < 4; hop++) {
      this.checkPause();
      if (new URL(url).origin !== this.origin) throw new Error('Unexpected dashboard redirect');
      const res = await safeFetch(url, { tag: this.tag, headers: this.headers(), redirect: 'manual' });
      if (res) this.keep(res);
      const location = res && res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (location) { url = new URL(location, url).toString(); continue; }
      const body = res ? await res.text() : null;
      assertNotBlocked(res, body, this.tag);
      if (!res!.ok) throw new Error(`${this.tag}: HTTP ${res!.status} from ${redactUrl(url)}`);
      return body!;
    }
    throw new Error(`${this.tag}: too many redirects`);
  }

  async post(handler: string, form: Record<string, string>): Promise<string> {
    this.checkPause();
    const url = `${this.origin}/PublicDashboard?handler=${handler}`;
    const res = await safeFetch(url, {
      tag: this.tag,
      method: 'POST',
      redirect: 'manual',
      headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded' }),
      body: new URLSearchParams(form).toString(),
    });
    if (res) this.keep(res);
    const location = res && res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (location) return this.get(location);
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, this.tag);
    if (!res!.ok) throw new Error(`${this.tag}: HTTP ${res!.status} from ${redactUrl(url)}`);
    return body!;
  }
}

export function dashboard(host: 'highpeak' | 'staffsmoorlands' | 'portsmouth'): BinAdapter {
  const origin = host === 'portsmouth'
    ? 'https://recyclingandrubbish.portsmouth.gov.uk'
    : 'https://bins.' + host + '.gov.uk';
  const tag = 'PublicDashboard:' + host;

  async function search(raw: string) {
    const postcode = normalisePostcode(raw);
    const session = new DashboardSession(origin, tag);
    const start = await session.get('/PublicDashboard');
    const token = tokenOf(start);
    if (!token) throw new Error(`${tag}: no form token`);
    const page = await session.post('SearchPostcode', { SelectedPostcode: postcode, __RequestVerificationToken: token });
    return { session, page, postcode, rows: peakPremises(page, postcode) };
  }

  async function lookupSelection(pc: string, uprn: string, expected?:string) {
    const { session, page, postcode, rows } = await search(pc);
    const selected = rows.find(r => r.uprn === uprn);
    if (!selected || (expected!==undefined && selected.display!==expected)) return null;
    const token = tokenOf(page);
    if (!token) throw new Error(`${tag}: no form token after search`);
    const result = await session.post('SelectPrem', {
      SelectedPostcode: postcode, SelectedPremises: selected.uprn, __RequestVerificationToken: token,
    });
    return { address: selected.display, collections: peakEventDates(peakEvents(result)) };
  }

  return {
    lookupSelection,
    async lookupOffered({postcode,uprn,display}) {
      return (await lookupSelection(postcode,uprn,display))?.collections ?? null;
    },
    async lookupAddresses(pc) { return (await search(pc)).rows; },
    async getCollections(a) { return (await lookupSelection(a.postcode, a.uprn))?.collections ?? []; },
  };
}

export const highPeakAdapter = dashboard('highpeak');
export const moorlandsAdapter = dashboard('staffsmoorlands');
