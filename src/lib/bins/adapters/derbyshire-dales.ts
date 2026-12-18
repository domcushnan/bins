/**
 * Derbyshire Dales District Council bin day adapter.
 * GSS: E07000035
 *
 * The council's "when is my collection" form (linked from its home page) runs
 * on its RenderForm self-service host, selfserve.derbyshiredales.gov.uk. See
 * _renderform-lookup.ts for the two requests:
 *
 *   lookupAddresses  POST /core/addresslookup  → { "U<uprn>": "<address>" }
 *   getCollections   GET the form, then POST /renderform/Form with FF2924=U<uprn>
 *
 * The answer is a "Your Collections" list grouped by week; each row has the
 * date ("Tuesday 22 December, 2026"), the container ("Domestic Waste 140L Bin")
 * and a bin picture whose file name carries the colour ("grey-bin.png").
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

export const DERBYSHIRE_DALES_GSS_CODE = 'E07000035';

const client = renderFormClient({
  name: 'Derbyshire Dales',
  base: 'https://selfserve.derbyshiredales.gov.uk',
  formPath: '/renderform?t=103&k=9644C066D2168A4C21BCDA351DA2642526359DFF',
  addressField: 'FF2924',
  searchNlpg: false,
  tag: 'derbyshire-dales',
});

function binType(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/glass/i.test(name)) return 'glass';
  if (/recycl/i.test(name)) return 'recycling';
  if (/domestic|refuse|general|residual|rubbish/i.test(name)) return 'general';
  return 'other';
}

function colour(image: string, type: BinCollection['bin_type']): string {
  const named = /\b(grey|blue|green|black|brown|purple|red)\b/i.exec(image.replace(/[-_.]/g, ' '));
  if (named) return named[1].toLowerCase();
  if (type === 'food') return 'grey';
  return 'unknown';
}

export function parseDerbyshireDalesCollections(html: string, now: Date = new Date()): BinCollection[] {
  if (!/Your Collections/i.test(html)) throw new Error('Derbyshire Dales: unexpected bin day result page');
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const rowRe =
    /<div class="col-sm-5">([\s\S]*?)<\/div>\s*<div class="col-sm-6">([\s\S]*?)<\/div>\s*<div class="col-sm-1">([\s\S]*?)<\/div>/gi;
  for (const m of html.matchAll(rowRe)) {
    const date = parseUkDate(decodeHtmlText(m[1]).replace(/,/g, ' ').replace(/\s+/g, ' '));
    if (!date || date < today) continue;
    const name = decodeHtmlText(m[2]);
    const image = /\bsrc="([^"]*)"/i.exec(m[3])?.[1]?.split('/').pop() ?? '';
    const type = binType(name);
    out.push({
      bin_type: type,
      date,
      colour: colour(image, type),
      frequency: type === 'food' ? 'weekly' : type === 'general' || type === 'recycling' ? 'fortnightly' : 'unknown',
      dateSource: 'council',
      notes: name,
    });
  }
  // A single visit can have multiple recycling containers. Preserve their
  // names together while counting each date/service only once.
  const visits = dedupeCollections(out);
  for (const visit of visits) {
    if (visit.bin_type !== 'recycling') continue;
    const containers = out.filter(c => c.date === visit.date && c.bin_type === 'recycling');
    const labels = new Set(containers.map(c => c.notes).filter(Boolean));
    if (labels.size > 1) visit.notes = [...labels].join(' + ');
  }
  return visits.sort((a, b) => a.date.localeCompare(b.date));
}

export const derbyshireDalesAdapter: BinAdapter = {
  lookupAddresses: (postcode: string) => client.lookupAddresses(postcode),

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    return parseDerbyshireDalesCollections(await client.fetchResultPage(address));
  },
};
