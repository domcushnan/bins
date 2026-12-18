/**
 * Shared helpers for SocietyWorks/WasteWorks councils (Sutton, Kingston, Merton).
 *
 * SocietyWorks deploys identical infrastructure for multiple London boroughs:
 * postcode → HTML <select> of property IDs, propertyId → iCalendar feed.
 * Bin type / colour inference is shared because the SUMMARY strings come from
 * the same upstream platform.
 */

import type { BinCollection } from '../types';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl|mixed/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/refuse|rubbish|domestic|general|residual|non.recycl/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|refuse|non.recycl|domestic/i, 'black'],
  [/blue|recycl|mixed/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
];

function inferBinType(summary: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(summary)) return t;
  return 'other';
}

function inferColour(summary: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(summary)) return c;
  return 'unknown';
}

/**
 * Parse SocietyWorks iCalendar feed.
 *
 * RFC 5545 line-folding (CRLF + whitespace = continuation) is unfolded first.
 * Each VEVENT yields one BinCollection. Frequency is inferred from the gap
 * between consecutive collections of the same bin_type.
 */
export function parseIcsCollections(ics: string, classify: (summary: string) => BinCollection['bin_type'] | undefined = inferBinType): BinCollection[] {
  const unfolded = ics.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + 56);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const collections: BinCollection[] = [];
  let inEvent = false;
  let summary = '';
  let dtstart = '';

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true; summary = ''; dtstart = '';
      continue;
    }
    if (line === 'END:VEVENT') {
      inEvent = false;
      if (summary && dtstart) {
        const iso = dtstart.slice(0, 10);
        const dateIso = iso.length === 8
          ? `${iso.slice(0, 4)}-${iso.slice(4, 6)}-${iso.slice(6, 8)}`
          : iso;
        if (dateIso >= today && dateIso <= cutoffStr) {
          collections.push({
            bin_type: classify(summary) ?? inferBinType(summary),
            date: dateIso,
            colour: inferColour(summary),
            frequency: 'unknown',
          });
        }
      }
      continue;
    }
    if (!inEvent) continue;
    if (line.startsWith('SUMMARY:')) summary = line.slice('SUMMARY:'.length).trim();
    else if (line.startsWith('DTSTART')) dtstart = line.split(':').pop()?.trim() ?? '';
  }

  // Infer frequency per bin_type from date gaps.
  const byType = new Map<BinCollection['bin_type'], string[]>();
  for (const c of collections) {
    if (!byType.has(c.bin_type)) byType.set(c.bin_type, []);
    byType.get(c.bin_type)!.push(c.date);
  }

  return collections.map(c => {
    const dates = byType.get(c.bin_type)!.sort();
    let frequency: BinCollection['frequency'] = 'unknown';
    if (dates.length >= 2) {
      const gap = Math.round(
        (new Date(dates[1]).getTime() - new Date(dates[0]).getTime()) / 86400000,
      );
      frequency =
        gap <= 8 ? 'weekly' :
        gap <= 16 ? 'fortnightly' :
        gap <= 35 ? 'monthly' : 'unknown';
    }
    return { ...c, frequency };
  });
}
