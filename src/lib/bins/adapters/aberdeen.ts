/**
 * Aberdeen City Council bin day adapter.
 * GSS: S12000033
 *
 * Granicus/Firmstep apibroker with two extra wrinkles over the
 * shared _firmstep helper:
 *   - Pre-fetch the service page to seed session cookies before the
 *     authapi call (AWSALB / PHPSESSID).
 *   - Two runLookups: first for a signed token, second for the actual
 *     collection dates (token threaded in via formValues).
 *
 * Hybrid: lookupAddresses surfaces the UPRN-finder placeholder UX (no
 * public postcode→UPRN exists). getCollections runs the full flow
 * inside sessionFlowAdapter, mirroring hartlepool.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import {
  acquireFirmstepSession,
  firmstepLookupUrl,
  firmstepLookupHeaders,
  firmstepRowsData,
  type FirmstepSession,
} from './_firmstep';

export const ABERDEEN_GSS_CODE = 'S12000033';

const BASE_URL = 'https://integration.aberdeencity.gov.uk';
const SERVICE_NAME = 'bin_collection_calendar___view';
const TOKEN_LOOKUP_ID = '583c08ffc47fe';
const COLLECTION_LOOKUP_ID = '5a3141caf4016';

interface AberdeenSession extends FirmstepSession {
  token: string;
}

const PREFIX_TO_BIN: Record<string, { bin_type: BinCollection['bin_type']; colour: string; frequency: BinCollection['frequency'] }> = {
  Garden:    { bin_type: 'garden',    colour: 'brown', frequency: 'fortnightly' },
  Recycling: { bin_type: 'recycling', colour: 'blue',  frequency: 'fortnightly' },
  General:   { bin_type: 'general',   colour: 'grey',  frequency: 'fortnightly' },
  Food:      { bin_type: 'food',      colour: 'green', frequency: 'weekly' },
  Glass:     { bin_type: 'glass',     colour: 'green', frequency: 'monthly' },
};

function parseAberdeenDate(raw: string): string | null {
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

async function acquireAberdeenSession(): Promise<AberdeenSession | null> {
  // Pre-fetch the service page for AWSALB/PHPSESSID session cookies.
  let preCookies = '';
  try {
    const preRes = await fetch(`${BASE_URL}/service/${SERVICE_NAME}`, {
      headers: { 'Accept': 'text/html' },
    });
    preCookies = (preRes.headers.get('set-cookie') ?? '')
      .split(/,(?=[A-Za-z0-9_-]+=)/)
      .map(c => c.split(';')[0].trim())
      .filter(Boolean)
      .join('; ');
  } catch { /* proceed without */ }

  const base = await acquireFirmstepSession(BASE_URL, SERVICE_NAME);
  if (!base) return null;

  const mergedCookies = [preCookies, base.cookies].filter(Boolean).join('; ');
  const session: FirmstepSession = { sid: base.sid, cookies: mergedCookies || undefined };

  // runLookup #1 — signed token.
  const tokenRes = await fetch(firmstepLookupUrl(BASE_URL, TOKEN_LOOKUP_ID, session), {
    method: 'POST',
    headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session),
  }).catch(() => null);
  if (!tokenRes || !tokenRes.ok) return null;

  const tokenText = await tokenRes.text().catch(() => '');
  const tokenRow = firmstepRowsData(tokenText)['0'];
  const token = typeof tokenRow?.['token'] === 'string' ? tokenRow['token'] : '';
  if (!token) return null;

  return { ...session, token };
}

const fmtDate = (d: Date) => d.toISOString().slice(0, 10);

const sessionImpl = sessionFlowAdapter<AberdeenSession>({
  gss_code: ABERDEEN_GSS_CODE,
  acquireSession: acquireAberdeenSession,

  // lookupAddresses overridden below with the placeholder UX.
  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (_address, session) =>
    firmstepLookupUrl(BASE_URL, COLLECTION_LOOKUP_ID, session),
  collectionRequestInit: (address, session) => {
    const today = new Date();
    const future = new Date();
    future.setDate(today.getDate() + 60);
    return {
      method: 'POST',
      headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session),
      body: JSON.stringify({
        formValues: {
          'Section 1': {
            nauprn: { value: address.uprn },
            token: { value: session.token },
            mindate: { value: fmtDate(today) },
            maxdate: { value: fmtDate(future) },
          },
        },
      }),
    };
  },

  parseCollections: (text): BinCollection[] => {
    const row = firmstepRowsData(text)['0'];
    if (!row) return [];

    const out: BinCollection[] = [];
    const datePattern = /^(Garden|Recycling|General|Food|Glass)Date(\d+)$/;
    for (const [key, value] of Object.entries(row)) {
      const m = datePattern.exec(key);
      if (!m || typeof value !== 'string' || !value) continue;
      const bin = PREFIX_TO_BIN[m[1]];
      if (!bin) continue;
      const date = parseAberdeenDate(value);
      if (!date) continue;
      out.push({
        bin_type: bin.bin_type,
        date,
        colour: bin.colour,
        frequency: bin.frequency,
        notes: `${m[1]} bin`,
      });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  },

  dedupe: false,
});

export const aberdeenAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    return [{
      uprn: '',
      display: `${pc} — enter your UPRN (find it at findmyaddress.co.uk)`,
      postcode: pc,
    }];
  },
  getCollections: sessionImpl.getCollections,
};

export { ABERDEEN_GSS_CODE as GSS_CODE };
