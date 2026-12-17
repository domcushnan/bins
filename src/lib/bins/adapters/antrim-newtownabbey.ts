/**
 * Antrim and Newtownabbey Borough Council bin day adapter.
 * GSS: N09000001
 *
 * Kentico CMS ASP.NET form with UpdatePanel (Sys.WebForms.PageRequestManager).
 *
 *   GET  /binchecker/ → __CMSCsrfToken + __VIEWSTATE + __VIEWSTATEGENERATOR
 *                       + session cookie.
 *   POST same URL (X-MicrosoftAjax: Delta=true) with postcode search
 *        → delta containing <option>s for the address dropdown.
 *   POST same URL (Delta) with ddlAddress trigger + UPRN → ViewState refresh
 *        (may already include the bin details panel inline).
 *   POST same URL (non-Delta) with the refreshed ViewState → full HTML with
 *        pnlBinDetails panel.
 *
 * Wired via sessionFlowAdapter with a custom proxy fetcher; acquireSession
 * captures the four Kentico fields + cookie; collection-lookup chains the
 * Delta + full POSTs inside async parseCollections.
 */

import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections } from '../parsing';
import { proxyEndpoint } from '../proxy';

const GSS_CODE = 'N09000001';
const BASE_URL = 'https://antrimandnewtownabbey.gov.uk';
const BIN_CHECKER_URL = `${BASE_URL}/binchecker/`;

const FIELD_SEARCH =
  'p$lt$ctl07$pageplaceholder$p$lt$ctl02$BinCollectionLookup$txtBinSearch';
const FIELD_SUBMIT =
  'p$lt$ctl07$pageplaceholder$p$lt$ctl02$BinCollectionLookup$btnBinSearch';
const FIELD_SELECT =
  'p$lt$ctl07$pageplaceholder$p$lt$ctl02$BinCollectionLookup$ddlAddress';
const PANEL_ID =
  'tp$lt$ctl07$pageplaceholder$p$lt$ctl02$BinCollectionLookup$pnlSearchResults';

const PROXY = proxyEndpoint('council-proxy');

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const BASE_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-GB,en;q=0.9',
  'Referer': BIN_CHECKER_URL,
};

interface CmsTokens {
  csrf: string;
  viewState: string;
  viewStateGenerator: string;
  cookie: string;
}

async function proxyFetch(url: string, init?: RequestInit): Promise<Response | null> {
  const options = {
    method: init?.method ?? 'GET',
    headers: init?.headers as Record<string, string> | undefined,
    body: typeof init?.body === 'string' ? init.body : undefined,
  };

  if (PROXY) {
    const res = await fetch(PROXY.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${PROXY.key}`,
      },
      body: JSON.stringify({ url, ...options }),
    }).catch(() => null);
    if (res?.ok) return res;
  }
  return fetch(url, {
    method: options.method,
    headers: { ...BASE_HEADERS, ...(options.headers ?? {}) },
    body: options.body,
    redirect: 'follow',
  }).catch(() => null);
}

function extractCmsTokens(html: string, cookieHeader: string): CmsTokens {
  const get = (name: string) =>
    html.match(new RegExp(`name="${name}"[^>]*value="([^"]*)"`, 'i'))?.[1] ?? '';
  return {
    csrf: get('__CMSCsrfToken'),
    viewState: get('__VIEWSTATE'),
    viewStateGenerator: get('__VIEWSTATEGENERATOR'),
    cookie: cookieHeader.split(';')[0],
  };
}

function extractUpdatedViewState(delta: string, current: string): string {
  return delta.match(/\|hiddenField\|__VIEWSTATE\|([^|]+)\|/)?.[1] ?? current;
}

function inferBinType(text: string): BinCollection['bin_type'] {
  const t = text.toLowerCase();
  if (/food/.test(t)) return 'food';
  if (/garden|green\s+waste/.test(t)) return 'garden';
  if (/glass/.test(t)) return 'glass';
  if (/clinical|medical/.test(t)) return 'clinical';
  if (/recycl|blue|paper|card|plastic|metal/.test(t)) return 'recycling';
  if (/general|residual|black|grey/.test(t)) return 'general';
  return 'other';
}

function inferColour(text: string): string {
  const t = text.toLowerCase();
  if (/blue/.test(t)) return 'blue';
  if (/green/.test(t)) return 'green';
  if (/brown/.test(t)) return 'brown';
  if (/black/.test(t)) return 'black';
  if (/grey/.test(t)) return 'grey';
  if (/red/.test(t)) return 'red';
  if (/yellow/.test(t)) return 'yellow';
  if (/purple/.test(t)) return 'purple';
  return 'unknown';
}

function parseDate(raw: string): string | null {
  let m = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;

  m = raw.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (m) {
    const months: Record<string, string> = {
      january: '01', february: '02', march: '03', april: '04',
      may: '05', june: '06', july: '07', august: '08',
      september: '09', october: '10', november: '11', december: '12',
    };
    const mo = months[m[2].toLowerCase()];
    if (mo) return `${m[3]}-${mo}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

function ajaxBody(tokens: CmsTokens, postcode: string, extras: Record<string, string>): string {
  return new URLSearchParams({
    'manScript': `${PANEL_ID}|${FIELD_SUBMIT}`,
    '__CMSCsrfToken': tokens.csrf,
    '__EVENTTARGET': '',
    '__EVENTARGUMENT': '',
    '__VIEWSTATE': tokens.viewState,
    '__VIEWSTATEGENERATOR': tokens.viewStateGenerator,
    '__ASYNCPOST': 'true',
    '__SCROLLPOSITIONX': '0',
    '__SCROLLPOSITIONY': '0',
    'lng': 'en-GB',
    [FIELD_SEARCH]: postcode,
    [FIELD_SUBMIT]: 'Go',
    ...extras,
  }).toString();
}

function ajaxHeaders(tokens: CmsTokens): Record<string, string> {
  const h: Record<string, string> = {
    ...BASE_HEADERS,
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'X-Requested-With': 'XMLHttpRequest',
    'X-MicrosoftAjax': 'Delta=true',
    'Cache-Control': 'no-cache',
  };
  if (tokens.cookie) h['Cookie'] = tokens.cookie;
  return h;
}

function parseCollectionHtml(html: string): BinCollection[] {
  const collections: BinCollection[] = [];

  const detailsMatch = html.match(
    /(?:pnlBinDetails|next bin collection)([\s\S]*?)(?:<\/div>|<\/section>|$)/i,
  );
  if (detailsMatch) {
    const panel = detailsMatch[1];
    const dateRaw = panel.match(/lblDate[^>]*>\s*([^<]+)/i)?.[1].trim() ?? '';
    const iso = parseDate(dateRaw);

    const binLabels: string[] = [];
    const binRe = /class="bin-icon"[\s\S]*?<strong>([^<]+)<\/strong>/gi;
    let bm: RegExpExecArray | null;
    while ((bm = binRe.exec(panel)) !== null) binLabels.push(bm[1].trim());

    if (iso && binLabels.length > 0) {
      for (const label of binLabels) {
        collections.push({
          bin_type: inferBinType(label),
          date: iso,
          colour: inferColour(label),
          frequency: 'fortnightly',
          notes: label,
        });
      }
    } else if (iso) {
      const text = panel.replace(/<[^>]+>/g, ' ');
      collections.push({
        bin_type: inferBinType(text),
        date: iso,
        colour: inferColour(text),
        frequency: 'fortnightly',
      });
    }
  }

  if (collections.length === 0) {
    const featureRe =
      /<div[^>]*class="[^"]*(?:feature-box[^"]*bins|bins[^"]*feature-box)[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
    let m: RegExpExecArray | null;
    while ((m = featureRe.exec(html)) !== null) {
      const inner = m[1];
      const textMatch = inner.replace(/<[^>]+>/g, ' ').match(/\S[\s\S]+/);
      const text = textMatch ? textMatch[0].trim() : '';
      const dateMatch =
        inner.match(/(?:class="[^"]*date[^"]*"|<p[^>]*>)\s*([\s\S]*?)(?:<\/p>|<\/div>)/i) ??
        inner.match(/(\d{1,2}[\/\s]\w+[\/\s]\d{4}|\d{1,2}\/\d{2}\/\d{4})/);
      const iso = parseDate(dateMatch ? dateMatch[1].replace(/<[^>]+>/g, '').trim() : '');
      if (!iso) continue;

      collections.push({
        bin_type: inferBinType(text),
        date: iso,
        colour: inferColour(text),
        frequency: 'fortnightly',
      });
    }
  }

  if (collections.length === 0) {
    const dateRe = /(\d{1,2}[\/\s][A-Za-z]+[\/\s]\d{4}|\d{1,2}\/\d{2}\/\d{4})/g;
    let dateMatch: RegExpExecArray | null;
    while ((dateMatch = dateRe.exec(html)) !== null) {
      const iso = parseDate(dateMatch[1]);
      if (!iso) continue;
      const start = Math.max(0, dateMatch.index - 200);
      const snippet = html.slice(start, dateMatch.index + 50).replace(/<[^>]+>/g, ' ');
      collections.push({
        bin_type: inferBinType(snippet),
        date: iso,
        colour: inferColour(snippet),
        frequency: 'fortnightly',
      });
    }
  }

  return dedupeCollections(collections);
}

export const antrimNewtownabbeyAdapter = sessionFlowAdapter<CmsTokens>({
  gss_code: GSS_CODE,
  fetcher: proxyFetch,
  acquireSession: async (): Promise<CmsTokens | null> => {
    const res = await proxyFetch(BIN_CHECKER_URL);
    if (!res || !res.ok) return null;
    const html = await res.text().catch(() => '');
    const cookieHeader = res.headers.get('set-cookie') ?? '';
    const tokens = extractCmsTokens(html, cookieHeader);
    return tokens.viewState ? tokens : null;
  },

  addressUrl: () => BIN_CHECKER_URL,
  addressRequestInit: (postcode, tokens) => ({
    method: 'POST',
    headers: ajaxHeaders(tokens),
    body: ajaxBody(tokens, postcode, {}),
  }),
  parseAddresses: (resultHtml, postcode): BinAddress[] => {
    const addresses: BinAddress[] = [];
    const optionRe = /<option\s[^>]*value="([^"]+)"[^>]*>([^<]+)<\/option>/gi;
    let match: RegExpExecArray | null;

    while ((match = optionRe.exec(resultHtml)) !== null) {
      const value = match[1].trim();
      const display = match[2]
        .trim()
        .replace(/&amp;/g, '&')
        .replace(/&#39;/g, "'")
        .replace(/&#x27;/g, "'");
      if (!value || value === '0' || /select|choose|please/i.test(display)) continue;
      addresses.push({ uprn: value, display, postcode });
    }

    if (addresses.length === 0 && /bin|collection|rubbish|waste/i.test(resultHtml)) {
      addresses.push({ uprn: postcode, display: postcode, postcode });
    }
    return addresses;
  },

  collectionUrl: () => BIN_CHECKER_URL,
  collectionRequestInit: (address, tokens) => ({
    method: 'POST',
    headers: ajaxHeaders(tokens),
    body: ajaxBody(tokens, address.postcode, {}),
  }),
  parseCollections: async (searchDelta, address, tokens): Promise<BinCollection[]> => {
    // searchDelta is the postcode-search AJAX response. Refresh ViewState from it.
    let viewState = extractUpdatedViewState(searchDelta, tokens.viewState);

    // Step 3: AJAX POST trigger ddlAddress with the selected UPRN.
    const selectRes = await proxyFetch(BIN_CHECKER_URL, {
      method: 'POST',
      headers: ajaxHeaders({ ...tokens, viewState }),
      body: new URLSearchParams({
        'manScript': `${PANEL_ID}|${FIELD_SELECT}`,
        '__CMSCsrfToken': tokens.csrf,
        '__EVENTTARGET': FIELD_SELECT,
        '__EVENTARGUMENT': '',
        '__VIEWSTATE': viewState,
        '__VIEWSTATEGENERATOR': tokens.viewStateGenerator,
        '__ASYNCPOST': 'true',
        '__SCROLLPOSITIONX': '0',
        '__SCROLLPOSITIONY': '0',
        'lng': 'en-GB',
        [FIELD_SEARCH]: address.postcode,
        [FIELD_SELECT]: address.uprn,
      }).toString(),
    });
    if (!selectRes || !selectRes.ok) return [];

    const selectDelta = await selectRes.text().catch(() => '');
    viewState = extractUpdatedViewState(selectDelta, viewState);

    if (/pnlBinDetails|next bin collection|bin-icon/i.test(selectDelta)) {
      const inline = parseCollectionHtml(selectDelta);
      if (inline.length > 0) return inline;
    }

    // Step 4: full-page POST to render pnlBinDetails.
    const fullHeaders: Record<string, string> = {
      ...BASE_HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    if (tokens.cookie) fullHeaders['Cookie'] = tokens.cookie;

    const fullRes = await proxyFetch(BIN_CHECKER_URL, {
      method: 'POST',
      headers: fullHeaders,
      body: new URLSearchParams({
        '__CMSCsrfToken': tokens.csrf,
        '__EVENTTARGET': FIELD_SELECT,
        '__EVENTARGUMENT': '',
        '__VIEWSTATE': viewState,
        '__VIEWSTATEGENERATOR': tokens.viewStateGenerator,
        '__SCROLLPOSITIONX': '0',
        '__SCROLLPOSITIONY': '0',
        'lng': 'en-GB',
        [FIELD_SEARCH]: address.postcode,
        [FIELD_SELECT]: address.uprn,
      }).toString(),
    });
    if (!fullRes || !fullRes.ok) return [];

    return parseCollectionHtml(await fullRes.text().catch(() => ''));
  },

  dedupe: false,
});

export { GSS_CODE as ANTRIM_NEWTOWNABBEY_GSS_CODE };
