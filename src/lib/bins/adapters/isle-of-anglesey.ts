/**
 * Isle of Anglesey County Council (Cyngor Sir Ynys Môn) bin day adapter.
 * GSS code: W06000001
 *
 * AchieveForms variant: not the standard /authapi+/apibroker/runLookup flow,
 * but the older /apibroker/?api=RunLookup with PHPSESSID acquired by visiting
 * the form page. Wired via sessionFlowAdapter with an async parseCollections
 * that does two nested runLookups (zone-lookup → upcoming-lookup).
 *
 *   lookupAddresses: RunLookup 61c43f6dabddb (postcode → NLPG)
 *   getCollections:
 *     ├─ RunLookup 6362261ca8334 (UPRN → calcEasting / calcNorthing)
 *     ├─ RunLookup 6256e25474dc6 (easting/northing → calcZone / calcZoneCollection)
 *     └─ RunLookup 6362261cadc73 (zone + date → upcoming subService rows)
 */

import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'W06000001';

const BASE = 'https://angleseycouncil-self.achieveservice.com';
const FORM_URL =
  `${BASE}/en/AchieveForms/` +
  `?form_uri=sandbox-publish://AF-Process-89048f70-485c-478f-a54b-7a8efa220be4` +
  `/AF-Stage-fb0d5987-1701-43b3-ae64-7d53f15b0ad4/definition.json` +
  `&redirectlink=/en&cancelRedirectLink=/en&consentMessage=yes`;

const LOOKUP_ADDRESS = '61c43f6dabddb';
const LOOKUP_SITE_INFO = '6362261ca8334';
const LOOKUP_ZONE = '6256e25474dc6';
const LOOKUP_UPCOMING = '6362261cadc73';

const UA = 'Mozilla/5.0 (compatible; BinDayBot/1.0)';

interface AngleseySession { sid: string }

function lookupUrl(lookupId: string, sid: string): string {
  return `${BASE}/apibroker/?api=RunLookup&app_name=AchieveForms` +
    `&sid=${encodeURIComponent(sid)}&id=${lookupId}`;
}

function lookupInit(sid: string, formValues: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': UA,
      'X-Requested-With': 'XMLHttpRequest',
      'Cookie': `PHPSESSID=${sid}`,
    },
    body: JSON.stringify({ formValues, tokens: formValues, inputs: {} }),
  };
}

function extractRows(text: string): Record<string, Record<string, string>> {
  try {
    const json = JSON.parse(text) as {
      integration?: { transformed?: { rows_data?: Record<string, Record<string, string>> } };
    };
    return json.integration?.transformed?.rows_data ?? {};
  } catch {
    return {};
  }
}

async function acquireAngleseySession(): Promise<AngleseySession | null> {
  const res = await fetch(FORM_URL, {
    headers: { 'User-Agent': UA },
    redirect: 'follow',
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/PHPSESSID=([^;]+)/);
  return match ? { sid: match[1] } : null;
}

const TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|green/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/black|grey|gray|general|residual/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/recycl|trolley|blue/i, 'blue'],
  [/black/i, 'black'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/yellow/i, 'yellow'],
  [/grey|gray|silver/i, 'grey'],
];

function inferBinType(s: string): BinCollection['bin_type'] {
  for (const [re, t] of TYPE_MAP) if (re.test(s)) return t;
  return 'other';
}
function inferColour(s: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(s)) return c;
  return 'unknown';
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
  jan: '01', feb: '02', mar: '03', apr: '04',
  jun: '06', jul: '07', aug: '08',
  sep: '09', oct: '10', nov: '11', dec: '12',
};

function parseAngleseyDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?$/);
  if (!m) return null;
  const [, d, mo, yr] = m;
  const moNum = MONTHS[mo.toLowerCase()];
  if (!moNum) return null;
  const year = yr ?? new Date().getFullYear().toString();
  return `${year}-${moNum}-${d.padStart(2, '0')}`;
}

export const isleOfAngleseyAdapter = sessionFlowAdapter<AngleseySession>({
  gss_code: GSS_CODE,
  acquireSession: acquireAngleseySession,

  addressUrl: (_postcode, session) => lookupUrl(LOOKUP_ADDRESS, session.sid),
  addressRequestInit: (postcode, session) =>
    lookupInit(session.sid, { postcode_search: postcode, calcLang: 'en' }),
  parseAddresses: (text, postcode): BinAddress[] => {
    return Object.values(extractRows(text)).map(row => ({
      uprn: row.uprn ?? row.name ?? '',
      display:
        row.display ??
        `${row.houseText ?? ''} ${row.street ?? ''}, ${row.town ?? ''}`.trim(),
      postcode: row.postcode ?? postcode,
    }));
  },

  collectionUrl: (_address, session) => lookupUrl(LOOKUP_SITE_INFO, session.sid),
  collectionRequestInit: (address, session) =>
    lookupInit(session.sid, { calcUPRN: address.uprn, calcLang: 'en' }),
  parseCollections: async (text, address, session): Promise<BinCollection[]> => {
    const siteRows = extractRows(text);
    const site = Object.values(siteRows)[0];
    if (!site) return [];

    const { calcEasting, calcNorthing } = site;
    if (!calcEasting || !calcNorthing) return [];

    // Step 2: easting/northing → zone.
    const zoneRes = await fetch(
      lookupUrl(LOOKUP_ZONE, session.sid),
      lookupInit(session.sid, {
        calcUPRN: address.uprn,
        calcEasting, calcNorthing,
        calcLang: 'en',
      }),
    ).catch(() => null);
    if (!zoneRes || !zoneRes.ok) return [];
    const zoneRows = extractRows(await zoneRes.text().catch(() => ''));
    const zone = Object.values(zoneRows)[0];
    if (!zone) return [];

    const { calcZone, calcZoneCollection } = zone;
    if (!calcZone || !calcZoneCollection) return [];

    // Step 3: zone + date → upcoming subService rows.
    const today = new Date().toISOString().slice(0, 10);
    const upcomingRes = await fetch(
      lookupUrl(LOOKUP_UPCOMING, session.sid),
      lookupInit(session.sid, {
        calcUPRN: address.uprn,
        calcEasting, calcNorthing,
        calcZone, calcZoneCollection,
        calcLang: 'en',
        calcDate: today,
      }),
    ).catch(() => null);
    if (!upcomingRes || !upcomingRes.ok) return [];
    const rows = Object.values(extractRows(await upcomingRes.text().catch(() => '')));

    const out: BinCollection[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const service = row.subService ?? '';
      const rawDate = row.subDate ?? '';
      const rawWithYear = /\d{4}$/.test(rawDate.trim())
        ? rawDate
        : `${rawDate} ${new Date().getFullYear()}`;
      const iso = parseAngleseyDate(rawWithYear);
      if (!iso) continue;

      const key = `${iso}:${service}`;
      if (seen.has(key)) continue;
      seen.add(key);

      let frequency: BinCollection['frequency'] = 'unknown';
      if (/recycl|trolley/i.test(service)) frequency = 'weekly';
      if (/green|garden/i.test(service)) frequency = 'fortnightly';

      out.push({
        bin_type: inferBinType(service),
        date: iso,
        colour: inferColour(service),
        frequency,
        notes: `${service} – ${row.subDay ?? ''}`.trim().replace(/–\s*$/, '') || undefined,
      });
    }
    return out;
  },

  dedupe: false,
});

export { GSS_CODE as ISLE_OF_ANGLESEY_GSS_CODE };
