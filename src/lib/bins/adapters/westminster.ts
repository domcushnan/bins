// The council directory covers all of Westminster. Narrow it by the street
// provided by the resident before showing options. Reports are weekly rules.
import { load } from 'cheerio';
import { londonDateKey } from '../collection-time';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode } from '../parsing';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'E09000033';

const BASE_URL = 'https://transact.westminster.gov.uk/env';
const STREETSEARCH = `${BASE_URL}/streetsearch.aspx`;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface WestSession {
  viewstate: string;
  eventval: string;
  cookies: string;
}

function extractHiddenField(html: string, name: string): string {
  return html.match(new RegExp(`name="${name}"[^>]*value="([^"]*)"`, 'i'))?.[1] ?? '';
}

const days = ['sun','mon','tue','wed','thu','fri','sat'];

function weekdays(value: string) {
  const found = new Set<number>();
  const pattern = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*(?:\s*(?:[-–]|to)\s*(sun|mon|tue|wed|thu|fri|sat)[a-z]*)?\b/g;
  for (const [, start, end] of value.toLowerCase().matchAll(pattern)) {
    for (let d = days.indexOf(start); ; d = (d + 1) % 7) {
      found.add(d);
      if (!end || d === days.indexOf(end)) break;
    }
  }
  return found;
}

export function parseStreetReport(html: string, now = new Date()): BinCollection[] {
  const $ = load(html);
  const start = Date.parse(londonDateKey(now));
  const out = new Map<string,BinCollection>();
  const regular = new Map<BinCollection['bin_type'],Map<number,Set<string>>>();
  for (const [panel, bin_type] of [['pnlrubbishcollection','general'],['pnlrecyclingcollections','recycling']] as const) {
    $('#' + panel + ' tr').each((_,tr) => {
      const cells = $(tr).find('td').map((_,td) => $(td).text().trim()).get();
      if (cells.length < 5 || cells.length > 7) return;
      const service = cells.length === 5 ? '' : cells[1];
      // The rubbish table is shared. Business-only recycling rows are separate.
      if (/business|commercial only|street clean/i.test(cells.join(' ')) || /commercial|trade/i.test(service)) return;
      const stream = /food/i.test(service) ? 'food' : /garden/i.test(service) ? 'garden' : bin_type;
      const schedule = regular.get(stream) ?? new Map<number,Set<string>>();
      regular.set(stream,schedule);
      const [week, times, weekend, weekendTimes] = cells.slice(-4);
      for (const [dayText,timeText] of [[week,times],[weekend,weekendTimes]]) {
        const range = timeText.match(/^([01]\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]\d|2[0-3]):([0-5]\d)$/);
        for (const day of weekdays(dayText)) {
          const slots = schedule.get(day) ?? new Set<string>();
          if (range) slots.add(range[1]+':'+range[2]+'–'+range[3]+':'+range[4]);
          schedule.set(day,slots);
        }
      }
    });
  }
  // https://www.westminster.gov.uk/recycling-and-rubbish/recycling-and-rubbish-collections/christmas-recycling
  // Only apply the special kerbside recycling visit to a Friday-only service.
  for (let i=0; i<14; i++) {
    const day = new Date(start + i * 86400000);
    const date = day.toISOString().slice(0,10);
    if (date==='2026-12-25') continue;
    for (const [stream,schedule] of regular) {
      const slots=schedule.get(day.getUTCDay());
      const moved=date==='2026-12-26' && schedule.has(5) && schedule.size===1 &&
        (stream==='recycling' || stream==='food');
      if (!slots && !moved) continue;
      out.set(date+stream,{ date,bin_type:stream,frequency:moved?'unknown':'weekly',colour:'unknown',
        dateSource:moved?'holiday':'estimate',collectionTimes:slots?[...slots].sort():[],
        notes:moved?'Special kerbside collection. Time unconfirmed.':'Estimated from the residential street timetable.' });
    }
  }
  return Array.from(out.values());
}

export function matchWestminster(html: string, street: string, postcode: string): BinAddress[] {
  const $ = load(html);
  const query = street.toLowerCase().trim();
  const rows: BinAddress[] = [];
  if (!query) return rows;
  $('select[name=dlstreets] option').each((_,el) => {
    const display = $(el).text().trim();
    const uprn = $(el).attr('value') || '';
    if (/^\d+$/.test(uprn) && display.toLowerCase().includes(query)) rows.push({ display, uprn, postcode });
  });
  const exact = rows.filter(r => r.display.toLowerCase() === query);
  return exact.length ? exact : rows;
}

const sessionImpl = sessionFlowAdapter<WestSession>({
  gss_code: GSS_CODE,
  acquireSession: async (): Promise<WestSession | null> => {
    const res = await fetch(STREETSEARCH, {
      headers: { 'User-Agent': BROWSER_UA },
    }).catch(() => null);
    if (!res || !res.ok) return null;

    const html = await res.text().catch(() => '');
    const viewstate = extractHiddenField(html, '__VIEWSTATE');
    const eventval = extractHiddenField(html, '__EVENTVALIDATION');
    if (!viewstate) return null;

    const cookies = (res.headers.get('set-cookie') ?? '')
      .split(',')
      .map(c => c.trim().split(';')[0])
      .join('; ');

    return { viewstate, eventval, cookies };
  },

  addressUrl: () => STREETSEARCH,
  parseAddresses: () => [],

  collectionUrl: () => STREETSEARCH,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': BROWSER_UA,
      'Referer': STREETSEARCH,
      'Origin': 'https://transact.westminster.gov.uk',
      ...(session.cookies ? { 'Cookie': session.cookies } : {}),
    },
    body: new URLSearchParams({
      '__VIEWSTATE': session.viewstate,
      '__EVENTVALIDATION': session.eventval,
      'dlstreets': address.uprn,
      'btnsearch': '    Search > >    ',
    }).toString(),
    redirect: 'follow',
  }),
  parseCollections: (html): BinCollection[] => {
    if (!html.includes('pnlrubbishcollection') && !html.includes('pnlrecyclingcollections')) {
      return [];
    }
    return parseStreetReport(html);
  },

  dedupe: false,
});

export const westminsterAdapter: BinAdapter = {
  async lookupAddresses(raw, detail) {
    const postcode = normalisePostcode(raw);
    if (!detail) return [{ postcode, uprn:'', display:'Enter your street' }];
    const res = await fetch(STREETSEARCH, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error('Westminster directory unavailable');
    return matchWestminster(await res.text(), detail, postcode);
  },
  getCollections: sessionImpl.getCollections,
};

export { GSS_CODE as WESTMINSTER_GSS_CODE };
