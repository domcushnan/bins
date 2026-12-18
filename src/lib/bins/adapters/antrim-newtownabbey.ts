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
 *   POST same URL (Delta) with ddlAddress trigger and an offered property.
 *   The returned panel includes the date and one or more bin icons.
 */

import { load } from 'cheerio';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections, parseUkDate } from '../parsing';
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
  'p$lt$ctl07$pageplaceholder$p$lt$ctl02$BinCollectionLookup$pnlSearchResults';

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
  if (/garden|brown bin|green\s+waste/.test(t)) return 'garden';
  if (/glass/.test(t)) return 'glass';
  if (/clinical|medical/.test(t)) return 'clinical';
  if (/recycl|wheelie box|blue|paper|card|plastic|metal/.test(t)) return 'recycling';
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

export function parseAntrimPanel(html: string): BinCollection[] {
  const $ = load(html);
  const panel = $('[id$=pnlBinDetails]').first();
  const raw = panel.find('[id$=lblDate]').text().replace(/,/g,'').trim();
  const date = parseUkDate(raw.replace(/^[a-z]+\s+/i,''));
  if (!date) return [];
  const rows: BinCollection[] = [];
  panel.find('.bin-icon').each((_,icon)=>{
    const label = $(icon).closest('li').find('strong').first().text().trim();
    if (!label) return;
    const colour = inferColour($(icon).attr('class') + ' ' + label);
    rows.push({bin_type:inferBinType(label), colour, date, frequency:'unknown', notes:label});
  });
  return dedupeCollections(rows);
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
    const $ = load(resultHtml);
    const addresses: BinAddress[] = [];
    $('[id$=ddlAddress] option').each((_, el) => {
      const uprn = $(el).attr('value')?.trim();
      const display = $(el).text().trim();
      if (!uprn || uprn === '0' || !display || /^(select|choose|please)\b/i.test(display)) return;
      addresses.push({ uprn, display, postcode });
    });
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
    const viewState = extractUpdatedViewState(searchDelta, tokens.viewState);

    // Step 3: AJAX POST trigger ddlAddress with the selected UPRN.
    const $ = load(searchDelta);
    if (!$('[id$=ddlAddress] option').toArray().some(el => $(el).attr('value') === address.uprn)) return [];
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
        [FIELD_SELECT]: address.uprn,
      }).toString(),
    });
    if (!selectRes || !selectRes.ok) return [];

    return parseAntrimPanel(await selectRes.text());
  },

  dedupe: false,
});

export { GSS_CODE as ANTRIM_NEWTOWNABBEY_GSS_CODE };
