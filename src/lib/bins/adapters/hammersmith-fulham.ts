/**
 * London Borough of Hammersmith and Fulham bin day adapter.
 * GSS: E09000013
 *
 * LocalGov Drupal "bin day lookup" widget on lbhf.gov.uk. Reachable via a
 * simple GET to the results page — the visible form POSTs to itself and is
 * just a thin redirect to:
 *   /bin-recycling-day/results?postcode={pc}&house-number={hn}
 *
 * Results identify regular weekdays for a postcode. Keep them separate
 * from a confirmed property calendar. No garden subscription is inferred.
 *
 * Result HTML shape (post-2026 site redesign):
 *   <div class="nearest-search-results">
 *     <p><strong>Your bin collection days are:</strong></p>
 *     <ol>
 *       <li><a href="/recycling" ...>Saturday and Wednesday - Recycling</a></li>
 *       <li><a href="/waste" ...>Saturday and Wednesday - Waste</a></li>
 *     </ol>
 *   </div>
 *
 * Multi-day services are split on " and " / ", ". Out-of-borough postcodes
 * return the page without `nearest-search-results` and with a "No results
 * were found…" message; we treat both signals as empty.
 */

import { load } from 'cheerio';
import { londonDateKey } from '../collection-time';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections, normalisePostcode } from '../parsing';

const GSS_CODE = 'E09000013';
const BASE_URL = 'https://www.lbhf.gov.uk';
const RESULTS_PATH = '/bin-recycling-day/results';

function buildResultsUrl(postcode: string, houseNumber = ''): string {
  const params = new URLSearchParams({
    postcode,
    'house-number': houseNumber,
  });
  return `${BASE_URL}${RESULTS_PATH}?${params.toString()}`;
}

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/non[ -]?recyclable/i, 'general'],
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/waste|rubbish|refuse|domestic|general/i, 'general'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}

// H&F Council, December 2026
// https://nextdoor.co.uk/agency-detail/england/london/hammersmith-council/
// https://fulhamwire.co.uk/fulham-bin-collection-days/
const holiday: Record<string,string> = {
  '2026-12-24':'2026-12-24', '2026-12-25':'2026-12-27', '2026-12-26':'2026-12-27',
  '2026-12-28':'2026-12-28', '2026-12-29':'2026-12-29', '2026-12-30':'2026-12-30',
  '2026-12-31':'2026-12-31', '2027-01-01':'2027-01-02', '2027-01-02':'2027-01-02',
  '2027-01-04':'2027-01-04',
};
const weekdays=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];

export function fulhamCollections(html:string,now=new Date()): BinCollection[] {
  const $=load(html);
  if(/no results were found/i.test($('.nearest-search-results').text())) return [];
  const today=londonDateKey(now);
  const start=Date.parse(today);
  const out:BinCollection[]=[];
  $('.nearest-search-results ol li').each((_,li)=>{
    const text=$(li).text().trim().replace(/\s+/g,' ');
    const [dayPart,description]=text.split(/\s+[-–]\s+/);
    if(!description) return;
    const bin_type=inferBinType(description);
    if(bin_type==='other') return;
    const days=dayPart.toLowerCase().split(/\s+and\s+|\s*,\s*|\s*&\s*/).map(d=>weekdays.indexOf(d));
    if(days.includes(-1)) return;
    // Include visits delayed from the previous two days. Apply changes once.
    for(let offset=-2;offset<42;offset++){
      const day=new Date(start+offset*86400000);
      if(!days.includes(day.getUTCDay())) continue;
      const usual=day.toISOString().slice(0,10);
      if(bin_type==='garden' && usual>='2026-12-28' && usual<'2027-01-18') continue;
      const shifted=holiday[usual];
      const date=shifted??usual;
      if(date<today) continue;
      out.push({date,bin_type,frequency:'weekly',colour:'unknown',dateSource:shifted?'holiday':'estimate'});
    }
  });
  return dedupeCollections(out).sort((a,b)=>a.date.localeCompare(b.date)||a.bin_type.localeCompare(b.bin_type));
}

export const hammersmithFulhamAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  // Address lookup: probe the results page; if the response has a result
  // block, return a single virtual address keyed by postcode (LBHF data is
  // street/area-level, not per-UPRN).
  addressUrl: (postcode) => buildResultsUrl(postcode),
  parseAddresses: (html, postcode): BinAddress[] => {
    if (!fulhamCollections(html).length) return [];
    const normalised = normalisePostcode(postcode);
    return [{ uprn: normalised, display: normalised, postcode: normalised }];
  },

  // Collection lookup: re-request the same results URL using the virtual
  // address's postcode and parse the day-of-week list.
  collectionUrl: (address) => buildResultsUrl(address.postcode),
  parseCollections: html=>fulhamCollections(html),

  // The factory already dedupes; we also dedupe inside parseCollections to
  // keep behaviour stable if collectionRetry is ever added.
  dedupe: false,
});

export { GSS_CODE as HAMMERSMITH_FULHAM_GSS_CODE };
