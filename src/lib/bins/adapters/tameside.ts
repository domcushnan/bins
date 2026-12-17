/**
 * Tameside Metropolitan Borough Council bin day adapter.
 * GSS: E08000008
 *
 * Classic ASP 3-step form (same shape as calderdale):
 *   GET — ASPSESSIONID cookie
 *   POST postcode + Form_1=Continue → address dropdown
 *   POST address selection + AdvanceSearch=Continue → calendar
 *     (<fieldset class="year"> with <tr class="month"> + day cells
 *      tagged with brown_bin_Icon / green_bin_Icon / etc.)
 */

import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'E08000008';
const BASE_URL = 'https://public.tameside.gov.uk/forms/bin-dates.asp';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface TamesideSession { cookies: string }

const BIN_ICON_MAP: Record<string, BinCollection['bin_type']> = {
  brown_bin: 'food',
  green_bin: 'recycling',
  blue_bin:  'recycling',
  black_bin: 'general',
  grey_bin:  'general',
  purple_bin: 'glass',
};

const ICON_COLOUR_MAP: Record<string, string> = {
  brown_bin: 'brown',
  green_bin: 'green',
  blue_bin:  'blue',
  black_bin: 'black',
  grey_bin:  'grey',
  purple_bin: 'purple',
};

function inferBinTypeFromIcon(alt: string): BinCollection['bin_type'] {
  for (const [key, type] of Object.entries(BIN_ICON_MAP)) {
    if (alt.toLowerCase().includes(key)) return type;
  }
  return 'other';
}
function inferColourFromIcon(alt: string): string {
  for (const [key, c] of Object.entries(ICON_COLOUR_MAP)) {
    if (alt.toLowerCase().includes(key)) return c;
  }
  return 'unknown';
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseCalendarHtml(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + 84);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const yearBlockRe = /<fieldset[^>]+class="year"[^>]*>([\s\S]*?)<\/fieldset>/gi;
  let yb: RegExpExecArray | null;
  while ((yb = yearBlockRe.exec(html)) !== null) {
    const yearMatch = yb[1].match(/class="yearHeader">(\d{4})</);
    if (!yearMatch) continue;
    const year = yearMatch[1];

    const monthRowRe = /<tr[^>]+class="month"[^>]*>([\s\S]*?)<\/tr>/gi;
    let mr: RegExpExecArray | null;
    while ((mr = monthRowRe.exec(yb[1])) !== null) {
      const monthMatch = mr[1].match(/<td[^>]+class="month"[^>]*>([^<]+)</i);
      if (!monthMatch) continue;
      const monthNum = MONTHS[monthMatch[1].toLowerCase().trim()];
      if (!monthNum) continue;

      const dayCellRe = /<td[^>]+class="[^"]*wrapper[^"]*day[^"]*"[^>]*>([\s\S]*?)<\/td>/gi;
      let dc: RegExpExecArray | null;
      while ((dc = dayCellRe.exec(mr[1])) !== null) {
        const dayMatch = dc[1].match(/<div[^>]+class="day"[^>]*>(\d{1,2})/);
        if (!dayMatch) continue;
        const iso = `${year}-${monthNum}-${dayMatch[1].padStart(2, '0')}`;
        if (iso < today || iso > cutoffStr) continue;

        const imgRe = /alt="([^"]*_bin_Icon)"/gi;
        const seen = new Set<string>();
        let im: RegExpExecArray | null;
        while ((im = imgRe.exec(dc[1])) !== null) {
          const alt = im[1];
          const bin_type = inferBinTypeFromIcon(alt);
          const colour = inferColourFromIcon(alt);
          const key = `${iso}:${bin_type}:${colour}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({
            bin_type,
            date: iso,
            colour,
            frequency: bin_type === 'food' ? 'weekly' : 'fortnightly',
            notes: alt.replace(/_Icon$/, '').replace(/_/g, ' '),
          });
        }
      }
    }
  }

  const globalSeen = new Set<string>();
  return out.filter(c => {
    const key = `${c.date}:${c.bin_type}:${c.colour}`;
    if (globalSeen.has(key)) return false;
    globalSeen.add(key);
    return true;
  });
}

const COMMON_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Referer': BASE_URL,
};

function extractCookie(res: Response): string {
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

export const tamesideAdapter = sessionFlowAdapter<TamesideSession>({
  gss_code: GSS_CODE,
  acquireSession: async (): Promise<TamesideSession | null> => {
    const res = await fetch(BASE_URL, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html,*/*' },
    }).catch(() => null);
    if (!res) return null;
    return { cookies: extractCookie(res) };
  },

  addressUrl: () => BASE_URL,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      ...COMMON_HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(session.cookies ? { 'Cookie': session.cookies } : {}),
    },
    body: new URLSearchParams({
      F01_I02_Postcode: postcode,
      F01_I03_Street: '',
      Form_1: 'Continue',
      history: ',1,',
    }).toString(),
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const selectMatch = html.match(
      /<select[^>]+name="F03_I01_SelectAddress"[^>]*>([\s\S]*?)<\/select>/i,
    );
    if (!selectMatch) return [];

    const out: BinAddress[] = [];
    const optRe = /<option\s+value="([^"]+)"[^>]*>([^<]+)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(selectMatch[1])) !== null) {
      const val = m[1].trim();
      const display = m[2].trim();
      if (val && display && !display.toLowerCase().includes('select')) {
        out.push({ uprn: val, display, postcode });
      }
    }
    return out;
  },

  collectionUrl: () => BASE_URL,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      ...COMMON_HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(session.cookies ? { 'Cookie': session.cookies } : {}),
    },
    body: new URLSearchParams({
      F01_I02_Postcode: address.postcode,
      F01_I03_Street: '',
      Form_1: 'Continue',
      history: ',1,',
    }).toString(),
  }),
  parseCollections: async (html, address, session): Promise<BinCollection[]> => {
    // html is the postcode-POST page; grab history token then POST the address.
    const histMatch = html.match(/name="history"\s+value="([^"]*)"/);
    const history = histMatch?.[1] ?? ',1,3,';

    const finalRes = await fetch(BASE_URL, {
      method: 'POST',
      headers: {
        ...COMMON_HEADERS,
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(session.cookies ? { 'Cookie': session.cookies } : {}),
      },
      body: new URLSearchParams({
        F03_I01_SelectAddress: address.uprn,
        F01_I02_Postcode: address.postcode,
        F01_I03_Street: '',
        AdvanceSearch: 'Continue',
        history,
      }).toString(),
    }).catch(() => null);
    if (!finalRes || !finalRes.ok) return [];

    return parseCalendarHtml(await finalRes.text().catch(() => ''));
  },

  dedupe: false,
});

export { GSS_CODE as TAMESIDE_GSS_CODE };
