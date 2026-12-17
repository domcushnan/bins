/**
 * Trafford Metropolitan Borough Council bin day adapter.
 * GSS: E08000009
 *
 * Trafford provides bin collection dates via a postcode lookup page at:
 *   https://legacy.trafford.gov.uk/bincollections
 *
 * Flow:
 *   1. Address lookup — GET the form page, POST postcode to get address list.
 *      Addresses are returned in a dropdown, each with a unique property ID.
 *
 *   2. Collection dates — select the address from the dropdown; the page
 *      returns the collection schedule for that property.
 *
 * All fetch-based — no Puppeteer required.
 */

import { dedupeCollections } from '../parsing';
import type { BinAddress,BinCollection } from '../types';
import { inferBinType,inferColour,parseUkDate } from './_verint-gm';
import type { BinAdapter } from './base';

const GSS_CODE = 'E08000009';
const BASE_URL = 'https://legacy.trafford.gov.uk/bincollections';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

// ── Parse helpers ──────────────────────────────────────────────────────────

const DATE_RE = /(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{2}\/\d{4})/gi;

function parseCollectionHtml(html: string): BinCollection[] {
  const collections: BinCollection[] = [];

  // Look for heading+dates structure
  const sectionRe = /<(?:h[2-5]|strong|th)[^>]*>([\s\S]*?)<\/(?:h[2-5]|strong|th)>([\s\S]*?)(?=<(?:h[2-5]|strong|th)[^>]*>|$)/gi;
  let sm: RegExpExecArray | null;

  while ((sm = sectionRe.exec(html)) !== null) {
    const heading = sm[1].replace(/<[^>]+>/g, '').trim();
    if (!heading || heading.length > 150) continue;
    const bin_type = inferBinType(heading);
    if (bin_type === 'other' && !/bin|waste|recycl|rubbish|collect|grey|black|brown|blue|green/i.test(heading)) continue;

    const colour = inferColour(heading);
    const body = sm[2];

    DATE_RE.lastIndex = 0;
    let dm: RegExpExecArray | null;
    while ((dm = DATE_RE.exec(body)) !== null) {
      const iso = parseUkDate(dm[0]);
      if (iso) {
        collections.push({
          bin_type,
          date: iso,
          colour,
          frequency: 'fortnightly',
          notes: heading,
        });
      }
    }
  }

  if (collections.length === 0) {
    // Fallback: generic date scan
    const allDates = [...html.matchAll(/(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4})/g)];
    for (const dm of allDates) {
      const iso = parseUkDate(dm[1]);
      if (!iso) continue;
      const idx = dm.index ?? 0;
      const ctx = html.slice(Math.max(0, idx - 400), idx + dm[1].length + 20);
      collections.push({
        bin_type: inferBinType(ctx),
        date: iso,
        colour: inferColour(ctx),
        frequency: 'unknown',
      });
    }
  }

  return dedupeCollections(collections);
}

// ── Address lookup ─────────────────────────────────────────────────────────

export async function lookupAddresses(postcode: string): Promise<BinAddress[]> {
  const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');

  let html = '';
  try {
    const res = await fetch(`${BASE_URL}?postcode=${encodeURIComponent(pc)}`, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept': 'text/html,application/xhtml+xml',
        'Referer': BASE_URL,
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) html = await res.text();
  } catch {
    // try POST
  }

  if (!html) {
    try {
      const res = await fetch(BASE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': BROWSER_UA,
          'Referer': BASE_URL,
          'Origin': 'https://legacy.trafford.gov.uk',
        },
        body: new URLSearchParams({ postcode: pc }).toString(),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) html = await res.text();
    } catch (err) {
      console.error('[TraffordAdapter] address lookup error:', String(err));
    }
  }

  if (!html) {
    // Site unavailable — return placeholder
    return [
      {
        uprn: '',
        display: `${pc} — enter your UPRN (find at https://uprn.uk)`,
        postcode: pc,
      },
    ];
  }

  const addresses: BinAddress[] = [];

  // Look for option elements in address select dropdown
  const optRe = /<option[^>]+value="([^"]+)"[^>]*>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(html)) !== null) {
    const val = m[1].trim();
    const display = m[2].replace(/<[^>]+>/g, '').trim();
    if (!val || val === '0' || !display || display.toLowerCase().includes('select')) continue;
    addresses.push({ uprn: val, display, postcode: pc });
  }

  // Also check for address links
  if (addresses.length === 0) {
    const linkRe = /href="([^"]*bincollection[^"]*[?&](?:uprn|id|address)=([^"&]+))"[^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = linkRe.exec(html)) !== null) {
      const uprn = m[2];
      const display = m[3].replace(/<[^>]+>/g, '').trim();
      if (uprn && display) addresses.push({ uprn, display, postcode: pc });
    }
  }

  return addresses;
}

// ── Collection lookup ──────────────────────────────────────────────────────

export async function getCollections(address: BinAddress): Promise<BinCollection[]> {
  let html = '';
  try {
    // Try direct UPRN URL first
    const res = await fetch(`${BASE_URL}?uprn=${address.uprn}`, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Referer': BASE_URL,
      },
    });
    if (res.ok) html = await res.text();
  } catch {
    // fall through
  }

  if (!html || !html.includes('collection')) {
    try {
      // Try with postcode + address selection
      const initRes = await fetch(`${BASE_URL}?postcode=${encodeURIComponent(address.postcode)}`, {
        headers: { 'User-Agent': BROWSER_UA },
      });
      if (!initRes.ok) return [];

      const res = await fetch(BASE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': BROWSER_UA,
          'Referer': BASE_URL,
          'Origin': 'https://legacy.trafford.gov.uk',
        },
        body: new URLSearchParams({
          postcode: address.postcode,
          address: address.uprn,
        }).toString(),
      });
      if (res.ok) html = await res.text();
    } catch (err) {
      console.error('[TraffordAdapter] collections error:', String(err));
      return [];
    }
  }

  if (!html) return [];
  return parseCollectionHtml(html);
}

export const traffordAdapter: BinAdapter = { lookupAddresses, getCollections };
export { GSS_CODE as TRAFFORD_GSS_CODE };
