// The Find My Nearest page posts two ordinary WordPress form requests.
// Both return HTML fragments in a JSON envelope. The council supplies the
// day and month for each service. Never extend them using a weekly rule.
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { parseUkDate, safeFetch } from '../parsing';

async function fragment(fields: Record<string, string>) {
  const res = await safeFetch('https://www.rother.gov.uk/wp-admin/admin-ajax.php', {
    tag: 'rother', method: 'POST', body: new URLSearchParams(fields),
  });
  if (!res?.ok) {
    console.warn('Rother form unavailable', res?.status ?? 'network failure');
    throw new Error('Rother lookup unavailable');
  }
  const json = await res.json().catch(() => null);
  if (json?.success !== true || typeof json.data !== 'string') {
    console.warn('Rother unexpected form response', res.status);
    throw new Error('Unexpected Rother response');
  }
  return json.data as string;
}

function text(html: string) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

export function parseRotherOptions(html: string, postcode: string) {
  const offers = new Map<string, BinAddress>();
  for (const [, uprn, label] of html.matchAll(/<option\b[^>]*\bvalue=["'](\d{5,12})["'][^>]*>([\s\S]*?)<\/option>/gi)) {
    const display = text(label);
    if (display.toUpperCase().replace(/\s/g, '').endsWith(postcode.toUpperCase().replace(/\s/g, ''))) {
      offers.set(uprn, {uprn, display, postcode});
    }
  }
  return [...offers.values()];
}

const types: Record<string, BinCollection['bin_type']> = {
  refuse: 'general', recycling: 'recycling', 'food waste': 'food', 'garden waste': 'garden',
};

export function parseRotherDates(html: string, now = new Date()) {
  const dates = new Map<string, BinCollection>();
  const today = londonDateKey(now);
  const pattern = /\b(Refuse|Recycling|Food Waste|Garden Waste):\s*([a-z]+day \d{1,2}(?:st|nd|rd|th)? [a-z]+(?: \d{4})?)\b/gi;
  for (const [, service, printed] of text(html).matchAll(pattern)) {
    const date = parseUkDate(printed, now);
    if (!date || date < today) continue;
    const weekday = new Date(date).toLocaleDateString('en-GB', {weekday: 'long', timeZone: 'UTC'});
    if (!printed.toLowerCase().startsWith(weekday.toLowerCase() + ' ')) continue;
    const bin_type = types[service.toLowerCase()];
    dates.set(date + bin_type, {date, bin_type, colour: 'unknown', frequency: 'unknown'});
  }
  return [...dates.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export const rotherAdapter: BinAdapter = {
  async lookupAddresses(postcode) {
    return parseRotherOptions(await fragment({action: 'get_address_for_postcode', postcodeSearch: postcode}), postcode);
  },
  async getCollections({uprn}) {
    if (!/^\d{5,12}$/.test(uprn)) return [];
    return parseRotherDates(await fragment({action: 'get_address_data', uprn, context: 'full-page'}));
  },
};
