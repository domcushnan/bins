/**
 * Broxtowe Borough Council bin day adapter.
 * GSS: E07000172
 *
 * The council's "When is my bin collection?" link redirects to a RenderForm
 * form on selfservice.broxtowe.gov.uk. See _renderform-lookup.ts for the
 * requests:
 *
 *   lookupAddresses  POST /core/addresslookup  → [{ Key: "U<uprn>", Value }]
 *   getCollections   GET the form, then POST /renderform/Form with FF5683=U<uprn>
 *
 * The POST moves the form on to its "Bin Details" page (not a completed
 * submission), which holds a table with one row per container:
 *   Bin Type | Collection Day | Last Collection | Next Collection
 * e.g. "BLACK 240L | Wednesday | <past date> | Wednesday, 30 December 2026".
 * Only the Next Collection date is used; the page says it already reflects
 * bank-holiday changes.
 *
 * Containers: black lid = general waste, green lid = recycling, brown lid =
 * garden waste, red lid / glass bag = glass.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jointAddresses, jointSchedule } from "../shared-service";
import { dedupeCollections, parseUkDate } from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';
import { renderFormClient } from './_renderform-lookup';

export const BROXTOWE_GSS_CODE = 'E07000172';

const client = renderFormClient({
  name: 'Broxtowe',
  base: 'https://selfservice.broxtowe.gov.uk',
  formPath: '/renderform?t=217&k=9D2EF214E144EE796430597FB475C3892C43C528',
  addressField: 'FF5683',
  searchNlpg: true,
  tag: 'broxtowe',
});

function binType(name: string): BinCollection['bin_type'] {
  if (/glass|\bred\b/i.test(name)) return 'glass';
  if (/brown|garden/i.test(name)) return 'garden';
  if (/green|recycl/i.test(name)) return 'recycling';
  if (/food/i.test(name)) return 'food';
  if (/black|refuse|general|residual/i.test(name)) return 'general';
  return 'other';
}

function colour(name: string, type: BinCollection['bin_type']): string {
  const named = /\b(black|green|brown|red|blue|grey|purple)\b/i.exec(name);
  if (named) return named[1].toLowerCase();
  if (type === 'glass') return 'red';
  return 'unknown';
}

function notes(name: string, type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'Black-lidded bin (general waste)';
    case 'recycling': return 'Green-lidded bin (recycling)';
    case 'garden': return 'Brown-lidded bin (garden waste)';
    case 'glass': return /bag/i.test(name) ? 'Glass bag' : 'Red-lidded bin (glass)';
    default: return name;
  }
}

export function parseBroxtoweCollections(html: string, now: Date = new Date()): BinCollection[] {
  const tableStart = html.search(/<table\b[^>]*class="bartec"/i);
  if (tableStart < 0) {
    if (/Bin Details/i.test(html)) return [];
    throw new Error('Broxtowe: unexpected bin day result page');
  }
  const tableEnd = html.indexOf('</table>', tableStart);
  const table = html.slice(tableStart, tableEnd < 0 ? undefined : tableEnd);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => decodeHtmlText(c[1]));
    if (cells.length < 4 || /^bin type$/i.test(cells[0])) continue;
    const name = cells[0];
    const date = parseUkDate(cells[3].replace(/,/g, ' ').replace(/\s+/g, ' '));
    if (!date || date < today) continue;
    const type = binType(name);
    out.push({
      bin_type: type,
      date,
      colour: colour(name, type),
      frequency: 'unknown',
      dateSource: 'council',
      notes: notes(name, type),
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const broxtoweAdapter: BinAdapter = {
  lookupAddresses: (postcode: string) => client.lookupAddresses(postcode),

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    return parseBroxtoweCollections(await client.fetchResultPage(address));
  },
};

// Keep the interactive picker separate from both background sweeps and the
// resident's estimated round. Only advance to Bin Details for an offered ID.
const pickerKey = BROXTOWE_GSS_CODE + '/property';
const picker: BinAdapter = {
  async lookupAddresses(postcode) {
    const compact = (s:string)=>s.toUpperCase().replace(/\s/g,'');
    const rows = await broxtoweAdapter.lookupAddresses(postcode);
    return rows.filter(row=>compact(row.display).endsWith(compact(postcode)))
      .map(row=>({...row,uprn:'bx-'+row.uprn}));
  },
  getCollections(row) {
    return broxtoweAdapter.getCollections({...row,uprn:row.uprn.slice(3)});
  },
};

export function broxtoweAddresses(postcode:string) {
  return jointAddresses(picker,pickerKey,postcode);
}

export function broxtoweSelection(postcode:string,id:string) {
  return jointSchedule(picker,pickerKey,postcode,id);
}
