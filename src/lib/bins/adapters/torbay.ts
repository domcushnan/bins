/**
 * Torbay Council bin day adapter.
 * GSS: E06000027
 *
 * The council's bin-collections page links to a RenderForm self-service form
 * on selfservice-torbay.servicebuilder.co.uk. See _renderform-lookup.ts for
 * the two requests:
 *
 *   lookupAddresses  POST /core/addresslookup  → [{ Key: "U<uprn>", Value }]
 *   getCollections   GET the form, then POST /renderform/Form with FF1168=U<uprn>
 *
 * The answer is a list (#resiCollectionDetails) with one row per collection:
 * an icon cell whose class names the service ("Domestic", "Recycling"), the
 * date ("Tuesday 22 December 2026") and the service name ("Domestic
 * Collection Service").
 *
 * The form builder treats the POST as a form submission (the page is titled
 * "Submission Complete"), so each schedule lookup may leave a submission
 * record on the council's side. Hence WRITES_ON_LOOKUP.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, parseUkDate } from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';
import { renderFormClient } from './_renderform-lookup';

/** Fetching a schedule submits the council's form (see header). */
export const WRITES_ON_LOOKUP = true;

export const TORBAY_GSS_CODE = 'E06000027';

const client = renderFormClient({
  name: 'Torbay',
  base: 'https://selfservice-torbay.servicebuilder.co.uk',
  formPath: '/renderform?t=62&k=09B72FF904A21A4B01A72AB6CCF28DC95105031C',
  addressField: 'FF1168',
  searchNlpg: false,
  tag: 'torbay',
});

function binType(text: string): BinCollection['bin_type'] {
  if (/food/i.test(text)) return 'food';
  if (/garden/i.test(text)) return 'garden';
  if (/glass/i.test(text)) return 'glass';
  if (/recycl/i.test(text)) return 'recycling';
  if (/domestic|refuse|general|residual|rubbish/i.test(text)) return 'general';
  return 'other';
}

function colour(text: string): string {
  const named = /\b(black|grey|green|blue|brown|purple|red)\b/i.exec(text);
  return named ? named[1].toLowerCase() : 'unknown';
}

function frequency(dates: string[]): BinCollection['frequency'] {
  if (dates.length < 2) return 'unknown';
  const days = (Date.parse(dates[1]) - Date.parse(dates[0])) / 86_400_000;
  if (days >= 5 && days <= 9) return 'weekly';
  if (days >= 12 && days <= 17) return 'fortnightly';
  if (days >= 19 && days <= 23) return 'three-weekly';
  return 'unknown';
}

export function parseTorbayCollections(html: string, now: Date = new Date()): BinCollection[] {
  const start = html.search(/<div\b[^>]*\bid="resiCollectionDetails"/i);
  if (start < 0) {
    if (/Upcoming collections/i.test(html)) return [];
    throw new Error('Torbay: unexpected bin day result page');
  }
  const today = londonToday(now);
  const rows: Array<{ date: string; service: string; cls: string }> = [];
  const parts = html.slice(start).split(/<div\b[^>]*\bclass="[^"]*\bresirow\b[^"]*"[^>]*>/i).slice(1);
  for (const part of parts) {
    const cls = /<div\b[^>]*\bclass="col ([^"]*)"/i.exec(part)?.[1] ?? '';
    const cells = [...part.matchAll(/<div\b[^>]*\bclass="col"[^>]*>([\s\S]*?)<\/div>/gi)].map((m) =>
      decodeHtmlText(m[1]),
    );
    if (cells.length < 2) continue;
    const date = parseUkDate(cells[0]);
    if (!date) continue;
    rows.push({ date, service: cells[1], cls });
  }
  const datesByType = new Map<BinCollection['bin_type'], string[]>();
  for (const r of rows) {
    const t = binType(`${r.service} ${r.cls}`);
    const list = datesByType.get(t) ?? [];
    if (!list.includes(r.date)) list.push(r.date);
    datesByType.set(t, list);
  }
  const out: BinCollection[] = [];
  for (const r of rows) {
    if (r.date < today) continue;
    const t = binType(`${r.service} ${r.cls}`);
    out.push({
      bin_type: t,
      date: r.date,
      colour: colour(r.service),
      frequency: frequency((datesByType.get(t) ?? []).sort()),
      dateSource: 'council',
      notes: r.service,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type));
}

export const torbayAdapter: BinAdapter = {
  lookupAddresses(postcode: string): Promise<BinAddress[]> {
    return client.lookupAddresses(postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    return parseTorbayCollections(await client.fetchResultPage(address));
  },
};
