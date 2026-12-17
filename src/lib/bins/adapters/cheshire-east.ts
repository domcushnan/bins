/**
 * Cheshire East Council bin day adapter.
 * GSS: E06000049
 *
 * The council's "My Collection Day" app (online.cheshireeast.gov.uk) is an
 * ASP.NET MVC site whose own jQuery fetches two HTML fragments. No session,
 * cookie or token is involved:
 *
 *   1. GET /MyCollectionDay/SearchByAjax/Search?postcode={pc}&propertyname=
 *        → links `<a class="select-csv-address" data-uprn="…">ADDRESS</a>`
 *   2. GET /MyCollectionDay/SearchByAjax/GetBartecJobList?uprn={uprn}&onelineaddress=
 *        → a table of upcoming Bartec jobs, one `<tr class="data-row">` each,
 *          with labels for weekday, DD/MM/YYYY date and job name
 *          ("Empty Standard Mixed Recycling", "Empty Bin 23L Kerbside Caddy").
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, parseUkDate, safeFetch } from '../parsing';
import { londonDateKey } from '../collection-time';

const GSS_CODE = 'E06000049';
const BASE = 'https://online.cheshireeast.gov.uk/MyCollectionDay/SearchByAjax';
const TAG = 'cheshire-east';

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function clean(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Address links from the postcode search fragment. */
export function parseCheshireEastAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*class="[^"]*select-csv-address[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const uprn = /data-uprn="(\d+)"/.exec(m[0])?.[1];
    const display = clean(m[1]);
    if (!uprn || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

function binTypeFor(job: string): BinCollection['bin_type'] {
  if (/caddy|food/i.test(job)) return 'food';
  if (/garden/i.test(job)) return 'garden';
  if (/glass/i.test(job)) return 'glass';
  if (/recycl/i.test(job)) return 'recycling';
  if (/general|residual|refuse|domestic/i.test(job)) return 'general';
  return 'other';
}

/** Cheshire East: black general bin, silver recycling bin, green garden bin. */
function colourFor(type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'black';
    case 'recycling': return 'silver';
    case 'garden': return 'green';
    default: return 'unknown';
  }
}

function tidyJobName(job: string): string {
  return job.replace(/^Empty\s+(?:Bin\s+)?/i, '').replace(/^Standard\s+/i, '').trim();
}

/** Upcoming collections from the Bartec job table, dropping past days. */
export function parseCheshireEastJobs(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  const seen = new Set<string>();
  const rowRe = /<tr\b[^>]*class="[^"]*data-row[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi;
  let m: RegExpExecArray | null;
  while ((m = rowRe.exec(html))) {
    const labels = [...m[1].matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gi)].map(l => clean(l[1]));
    const dateText = labels.find(l => /\d{1,2}\/\d{1,2}\/\d{4}/.test(l));
    if (!dateText) continue;
    const date = parseUkDate(dateText);
    if (!date || date < today) continue;
    const job = labels.filter(l => l !== dateText && !/^(mon|tues|wednes|thurs|fri|satur|sun)day$/i.test(l)).join(' ');
    const bin_type = binTypeFor(job);
    const key = `${date}:${bin_type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      bin_type,
      date,
      colour: colourFor(bin_type),
      frequency: bin_type === 'food' ? 'weekly' : 'fortnightly',
      notes: job ? tidyJobName(job) : undefined,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function getFragment(url: string): Promise<string> {
  const res = await safeFetch(url, {
    tag: TAG,
    headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'text/html, */*; q=0.01' },
  });
  if (!res) throw new Error('Cheshire East: request failed');
  if (!res.ok) throw new Error(`Cheshire East: HTTP ${res.status}`);
  return res.text();
}

export const cheshireEastAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const params = new URLSearchParams({ postcode, propertyname: '' });
    const html = await getFragment(`${BASE}/Search?${params}`);
    const addresses = parseCheshireEastAddresses(html, postcode);
    if (!addresses.length && !/results-panel/i.test(html)) {
      throw new Error('Cheshire East: unexpected address search response');
    }
    return addresses;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const params = new URLSearchParams({ uprn: address.uprn, onelineaddress: '' });
    const html = await getFragment(`${BASE}/GetBartecJobList?${params}`);
    if (!/job-details|results-panel/i.test(html)) {
      throw new Error('Cheshire East: unexpected job list response');
    }
    return parseCheshireEastJobs(html);
  },
};

export { GSS_CODE as CHESHIRE_EAST_GSS_CODE };
