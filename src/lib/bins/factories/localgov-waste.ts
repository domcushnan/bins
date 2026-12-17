/**
 * LocalGov Drupal waste-collection module factory.
 *
 * Councils on LocalGov Drupal (localgov_waste_collection) expose the same
 * two plain-GET pages under their schedule path:
 *   1. {path}/find?postcode={pc} → <select name="uprn"> of properties
 *   2. {path}/view/{uprn}        → <li class="waste-collection__day"> items:
 *        <time datetime="2026-12-23"> (or "23-12-2026")
 *        <span class="waste-collection__day--type">Food waste and recycling</span>
 *        <span class="waste-collection__day--colour …">Green bin</span>
 *
 * No session, cookies or form_build_id are needed for either GET.
 */

import type { BinAdapter } from '../adapters/base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from './html-scrape';
import { dedupeCollections, inferBinType as genericBinType, inferColour as genericColour } from '../parsing';

export interface LocalGovWasteConfig {
  gss_code: string;
  /** Absolute URL of the schedule page, e.g. https://www.example.gov.uk/waste-collection-schedule */
  scheduleUrl: string;
  /** Map the type text to a bin type. Defaults to the shared inferBinType. */
  inferBinType?: (typeText: string) => BinCollection['bin_type'];
  /** Map type text + colour badge text to a colour. Defaults to badge colour, then shared inferColour. */
  inferColour?: (typeText: string, badgeText: string) => string;
  frequency?: BinCollection['frequency'];
  baseHeaders?: HeadersInit;
}

function clean(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#\d+;/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseLocalGovAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const optRe = /<option\s+value="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(html)) !== null) {
    const display = clean(m[2]);
    if (m[1] && display) out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

/** Accepts "2026-12-23" or "23-12-2026" (and "/" separators). */
function toIsoDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

const BADGE_COLOURS = /\b(green|blue|brown|grey|gray|black|purple|red|burgundy|white|orange|yellow)\b/i;

export function parseLocalGovCollections(
  html: string,
  opts: Pick<LocalGovWasteConfig, 'inferBinType' | 'inferColour' | 'frequency'> = {},
): BinCollection[] {
  const binType = opts.inferBinType ?? genericBinType;
  const colourOf =
    opts.inferColour ??
    ((typeText: string, badgeText: string) => {
      const b = badgeText.match(BADGE_COLOURS);
      return b ? b[1].toLowerCase().replace('gray', 'grey') : genericColour(typeText);
    });

  const out: BinCollection[] = [];
  const dayRe = /<li\s+class="waste-collection__day">([\s\S]*?)<\/li>/gi;
  let dayMatch: RegExpExecArray | null;
  while ((dayMatch = dayRe.exec(html)) !== null) {
    const inner = dayMatch[1];
    const dt = inner.match(/<time\s+datetime="([^"]+)"/i);
    const date = dt ? toIsoDate(dt[1]) : null;
    if (!date) continue;
    const typeMatch = inner.match(/waste-collection__day--type[^>]*>([\s\S]*?)<\/span>/i);
    if (!typeMatch) continue;
    const typeText = clean(typeMatch[1]);
    const badge = inner.match(/waste-collection__day--colour[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const badgeText = badge ? clean(badge[1]) : '';
    out.push({
      bin_type: binType(typeText),
      date,
      colour: colourOf(typeText, badgeText),
      frequency: opts.frequency ?? 'fortnightly',
      notes: typeText || undefined,
    });
  }
  return dedupeCollections(out);
}

export function localGovWasteAdapter(config: LocalGovWasteConfig): BinAdapter {
  const base = config.scheduleUrl.replace(/\/+$/, '');
  return htmlScrapeAdapter({
    gss_code: config.gss_code,
    addressUrl: (postcode) => `${base}/find?postcode=${encodeURIComponent(postcode)}`,
    parseAddresses: parseLocalGovAddresses,
    collectionUrl: (address) => `${base}/view/${encodeURIComponent(address.uprn)}`,
    parseCollections: (html) => parseLocalGovCollections(html, config),
    baseHeaders: { 'Accept-Language': 'en-GB,en;q=0.9', ...(config.baseHeaders as Record<string, string> | undefined) },
    dedupe: false,
  });
}
