/**
 * Angus (S12000041) bin day adapter.
 *
 * MyAngus runs the "Bin collection dates V3" AchieveForms process. Its
 * published form definition (GET /api/get-document/json?uri=sandbox-publish://
 * AF-Process-a15a2788-…/AF-Stage-6d652139-…/definition.json) names the
 * apibroker lookups the form runs, all in section "Section 3":
 *
 *   686cdfffd9945  { search }                      → { formatted_search }
 *   65a5507c8d3e6  { search, formatted_search }    → address rows (UPRN, display)
 *   66587d491feab  { serviceUPRN, currentDate }    → next date per bin colour
 *                                                    (binDate, binTypeList)
 *
 * Each step opens an anonymous authapi session first. Only lookups are run;
 * the form is never saved or submitted.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode } from '../parsing';
import { londonDateKey } from '../collection-time';
import { achieveRows, achieveStr, openAchieveSession, runAchieveLookup } from './_achieve-lookup';

export const GSS_CODE = 'S12000041';
const PORTAL = 'https://myangus.angus.gov.uk';
const SECTION = 'Section 3';
const TAG = 'Angus';

const LOOKUP_FORMAT_POSTCODE = '686cdfffd9945';
const LOOKUP_ADDRESSES = '65a5507c8d3e6';
const LOOKUP_COLLECTIONS = '66587d491feab';

// Bin colours as the form itself describes them.
const BINS: Record<string, { type: BinCollection['bin_type']; label: string }> = {
  brown: { type: 'food', label: 'Food waste' },
  green: { type: 'garden', label: 'Garden waste (subscribers only)' },
  grey: { type: 'recycling', label: 'Plastic bottles, tubs, pots and trays, cans and cartons' },
  purple: { type: 'general', label: 'Non-recycling waste' },
  blue: { type: 'recycling', label: 'Paper, card and cardboard' },
};

function frequencyOf(raw: string): BinCollection['frequency'] {
  const t = raw.toLowerCase();
  if (/every 4 weeks|four weeks|monthly/.test(t)) return 'monthly';
  if (/every 3 weeks|three weeks/.test(t)) return 'three-weekly';
  if (/every 2 weeks|two weeks|fortnight/.test(t)) return 'fortnightly';
  if (/weekly/.test(t)) return 'weekly';
  return 'unknown';
}

export function parseCollectionRows(rows: Array<Record<string, unknown>>, now: Date = new Date()): BinCollection[] {
  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  for (const r of rows) {
    const date = achieveStr(r.binDate).match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
    const colourRaw = achieveStr(r.binTypeList);
    if (!date || !colourRaw || date < today) continue;
    const colour = colourRaw.toLowerCase();
    const bin = BINS[colour];
    out.push({
      bin_type: bin?.type ?? 'other',
      date,
      colour,
      frequency: frequencyOf(achieveStr(r.binCollected)),
      dateSource: 'council',
      notes: bin ? `${colourRaw} bin: ${bin.label}` : `${colourRaw} bin`,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const angusAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const session = await openAchieveSession(PORTAL, TAG);
    const fmt = await runAchieveLookup(PORTAL, TAG, session, LOOKUP_FORMAT_POSTCODE, SECTION, { search: pc });
    const formatted = achieveStr(achieveRows(fmt)[0]?.formatted_search) || pc;
    const body = await runAchieveLookup(PORTAL, TAG, session, LOOKUP_ADDRESSES, SECTION, {
      search: pc,
      formatted_search: formatted,
    });
    const out: BinAddress[] = [];
    for (const r of achieveRows(body)) {
      const uprn = achieveStr(r.UPRN);
      const display = (achieveStr(r.display) || achieveStr(r.name)).replace(/\s+/g, ' ');
      if (!uprn || !display) continue;
      out.push({ uprn, display, postcode: achieveStr(r.postcode) ? normalisePostcode(achieveStr(r.postcode)) : pc });
    }
    return out;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const session = await openAchieveSession(PORTAL, TAG);
    const body = await runAchieveLookup(PORTAL, TAG, session, LOOKUP_COLLECTIONS, SECTION, {
      serviceUPRN: address.uprn,
      servicePostcode: address.postcode,
      currentDate: londonDateKey(new Date()),
    });
    return parseCollectionRows(achieveRows(body));
  },
};
