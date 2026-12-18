import {londonMinutesOfDay} from './collection-time';
import {WRITES_ON_LOOKUP} from './health/write-on-lookup';
import type { BinAdapter } from './adapters/base';
import type { BinAddress, BinCollection, CollectionWindow } from './types';

// Serve reviewed read-only integrations during rollout without creating a
// council record. Retain administrative disables and existing configured integrations.
// Exclude form submissions that would write a record on the council's side.
const independent = new Set([
  'E07000068', // Brentwood public recycling map
  'E06000053', // Isles of Scilly, St Mary's street timetable
  'E07000216', // Waverley
  'E07000074', 'E07000102', 'E07000042', // Maldon, Three Rivers, Mid Devon
  'E07000127', // West Lancashire
  'E07000139', // north-kesteven
  'E07000039', // south-derbyshire
  'E07000124', // ribble-valley
  'E07000210', // mole-valley
  'E07000062', // hastings
  'E07000112', // folkestone-hythe
  'E07000077', // uttlesford
  'E07000196', // south-staffordshire
  'E07000043', 'E07000103', // North Devon, Watford
  'E07000046', 'E07000179', 'E07000180', // Torridge, South Oxfordshire and Vale of White Horse
  'E07000138', // Lincoln
  'E07000087', 'E07000034', 'E07000220', // Fareham, Chesterfield, Rugby
  'E07000108', // Dover
  'E07000061', 'E07000063', 'E07000073', // Eastbourne, Lewes, Harlow
  'E07000192', 'E07000213', 'E07000215', // Cannock Chase, Spelthorne, Tandridge
  'E07000170', 'E07000174', 'E07000036', // Ashfield, Mansfield, Erewash
  'E07000146', 'E07000241', 'E07000243', // West Norfolk, Welwyn Hatfield, Stevenage
  'E07000082', 'E07000083', 'E07000239', // Stroud, Tewkesbury, Wyre Forest
  'E07000037', 'E07000198', // High Peak and Staffordshire Moorlands
  'E07000200', 'E07000203', // Babergh and Mid Suffolk
  'E07000199', // Tamworth
  'E07000144', 'E07000149', // Broadland and South Norfolk
  'E07000234', 'E07000235', 'E07000236', 'E07000237', // Worcestershire
  'E07000093', 'E07000094', 'E07000085', 'E07000226', // Test Valley, Winchester, East Hampshire, Crawley
  'E07000105', 'E07000111', 'E07000116', // Ashford, Sevenoaks, Tunbridge Wells
  'E07000032', 'E07000195', // Amber Valley, Newcastle-under-Lyme
]);
export function norwichMap(code:string,row:unknown){
  if(code!=='E07000148'||!row||typeof row!=='object')return false;
  const plan=row as Record<string,unknown>;
  return plan.gss_code===code && plan.active===false && plan.adapter_type==='whitespace' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Works from a home connection but the Whitespace portal returns 403 to Vercel; inactive, no workaround.';
}

export function jointService(code: string, row: unknown) {
  if(Object.hasOwn(WRITES_ON_LOOKUP,code)) return false;
  if(norwichMap(code,row))return true;
  if((code==='E08000023'||code==='E06000045') && row && typeof row==='object'){
    const entry=row as Record<string,unknown>;
    return entry.gss_code===code && entry.active===true && entry.adapter_type==='custom';
  }
  // The legacy Drupal AJAX probe returned empty address lists. The separate
  // browser calendar path rejects empty lists and never runs the old probe.
  // Restrict this migration to that specific historical failure.
  if(code==='E08000031' && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='custom' &&
      plan.scrape_status==='error' && plan.last_success==='2026-12-17T03:32:14.348+00:00' &&
      plan.notes==='Drupal FMN AJAX address lookup works (returns UPRNs via insert command). Collection POST returns generic bin info page — dates are JS-rendered, AJAX collection endpoint returns server error. Requires Playwright. | 18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading "No addresses found".';
  }
  // Offline weekday calendar only. Leave the planned property integration inactive.
  if(code==='N09000005' && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='custom' &&
      plan.scrape_status==='planned' && plan.last_success===null &&
      plan.notes==='No per-address API — Bin-Ovation app only';
  }
  // Only the untouched placeholder for the City's published estate services.
  if(code==='E09000001' && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='planned' &&
      plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped===null &&
      plan.base_url==='https://www.cityoflondon.gov.uk' &&
      plan.notes==='No address lookup; fixed schedules by property type.';
  }
  // Resident-selected calendars cover the two original login-only plans.
  if((code==='E07000090'||code==='E06000017') && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    const havant=code==='E07000090';
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='planned' &&
      plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped===null &&
      plan.base_url===(havant?'https://waste.havant.gov.uk':'https://www.rutland.gov.uk') &&
      plan.notes===(havant?'Online calendar needs a login; otherwise PDF area calendars. No adapter.':
        'Collection days need a MyAccount sign-in; otherwise blank PDF calendars.');
  }
  if(code==='E07000068' && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='planned' &&
      plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped===null &&
      plan.base_url==='https://www.brentwood.gov.uk' &&
      plan.notes==='Map gives a usual weekday and a route PDF only; no dated lookup.';
  }
  if(code==='E07000122' && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='planned' &&
      plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped===null &&
      plan.base_url==='https://www.pendle.gov.uk/binday' &&
      plan.notes==='Map gives weekday and frequency pattern only, not published dates.';
  }
  if(code==='E07000125' && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='planned' &&
      plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped===null &&
      plan.base_url==='https://www.rossendale.gov.uk' &&
      plan.notes==='Directory search links to zone PDF calendars only.';
  }
  if(code==='E07000219' && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='planned' &&
      plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped===null &&
      plan.base_url==='https://www.nuneatonandbedworth.gov.uk' &&
      plan.notes==='No postcode lookup; dates only in colour-coded PDF calendars. No adapter.';
  }
  // Kirklees uses resident-selected printed calendars, never the property cache.
  if(code==='E08000034' && row && typeof row==='object'){
    const entry=row as Record<string,unknown>;
    return entry.gss_code===code && entry.active===true && entry.adapter_type==='custom';
  }
  // The batch 7 seed only marked this as planned because a browser
  // adapter was missing. A configured, previously live or edited row wins.
  // The two older eform hosts in the seed have been superseded by the
  // shared forms.southandvale.gov.uk service linked by both councils.
  if ((code === 'E07000179' || code === 'E07000180') && row && typeof row === 'object') {
    const plan = row as Record<string,unknown>;
    const oldHost = code === 'E07000179' ? 'https://eform.southoxon.gov.uk' : 'https://eform.whitehorsedc.gov.uk';
    return plan.gss_code === code && plan.active === false && plan.adapter_type === 'planned' &&
      plan.scrape_status === 'planned' && plan.last_success === null && plan.base_url === oldHost &&
      plan.notes === 'Ebase form behind a gateway that filters by user agent; not built.';
  }
  // Only the unchanged placeholder predating the council calendar adapter.
  if(code==='E07000098' && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='planned' &&
      plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped===null &&
      plan.base_url==='https://hertsmere-services.onmats.com' &&
      plan.notes==='Lookup gives weekday and calendar letter only; dates are in PDFs. No adapter.';
  }
  if(code==='E07000209' && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='planned' &&
      plan.scrape_status==='planned' && plan.last_success===null &&
      plan.base_url==='https://my.guildford.gov.uk' &&
      plan.notes==='Lookup is a Salesforce Experience Cloud component that needs a browser; no adapter yet.';
  }
  // The June 2026 calendar runs on a separate AchieveForms service. Only
  // replace the untouched placeholder for the old council website.
  if (code === 'E07000009' && row && typeof row === 'object') {
    const plan = row as Record<string,unknown>;
    return plan.gss_code === code && plan.active === false && plan.adapter_type === 'planned' &&
      plan.scrape_status === 'error' && plan.last_success === null && plan.last_scraped === null &&
      plan.base_url === 'https://www.eastcambs.gov.uk' &&
      plan.notes === 'Council site answers 403 to plain requests; no adapter.';
  }
  // Fenland Bins is a separate read-only app service. Keep later disables.
  if(code==='E07000010' && row && typeof row==='object'){
    const plan=row as Record<string,unknown>;
    return plan.gss_code===code && plan.active===false && plan.adapter_type==='planned' &&
      plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
      plan.base_url==='https://www.fenland.gov.uk' &&
      plan.notes==='Council site is behind a Cloudflare challenge; the only reachable data is a third-party API we could not confirm belongs to the council. No adapter.';
  }
  // Only replace the untouched batch 13 plan. This integration explicitly
  // asks for a street section and never infers one from a postcode.
  if (code === 'E06000053' && row && typeof row === 'object') {
    const plan = row as Record<string,unknown>;
    return plan.gss_code === code && plan.active === false && plan.adapter_type === 'planned' &&
      plan.scrape_status === 'planned' && plan.last_success === null && plan.last_scraped === null &&
      plan.base_url === 'https://www.scilly.gov.uk' &&
      plan.notes === 'No address lookup; street-to-weekday table only.';
  }
  // The public Plymouth form now offers a picker and dated results.
  if (code === 'E06000026' && row && typeof row === 'object') {
    const plan = row as Record<string,unknown>;
    return plan.gss_code === code && plan.active === false && plan.adapter_type === 'planned' &&
      plan.scrape_status === 'planned' && plan.last_success === null && plan.last_scraped === null &&
      plan.base_url === 'https://plymouth-self.achieveservice.com' &&
      plan.notes === 'Main site Cloudflare-challenged; Achieve form definition not reachable, so no postcode address lookup yet.';
  }
  // Match the historical planned entry for the missing browser adapter.
  // A new probe, a previous success or any change of status takes priority.
  if (code === 'S12000005' && row && typeof row === 'object') {
    const plan = row as Record<string,unknown>;
    return plan.gss_code === code && plan.active === false && plan.adapter_type === 'playwright' &&
      plan.scrape_status === 'planned' && plan.last_success === null &&
      plan.last_scraped === '2026-05-24T19:39:29.254+00:00' &&
      plan.notes === 'JS-rendered form, platform unknown — headless browser likely needed';
  }
  // The public Midlothian picker now works without a login. Only replace
  // the historic planned entry for the missing adapter.
  if (code === 'S12000019' && row && typeof row === 'object') {
    const plan = row as Record<string,unknown>;
    return plan.gss_code === code && plan.active === false && plan.adapter_type === 'custom' &&
      plan.scrape_status === 'planned' && plan.last_success === null &&
      plan.last_scraped === '2026-05-24T19:39:31.674+00:00' &&
      plan.notes === 'Granicus login portal (my.midlothian.gov.uk) requires authentication; Jadu directory not publicly accessible';
  }
  // The historical placeholder for the missing My Inverclyde map integration.
  if (code === 'S12000018' && row && typeof row === 'object') {
    const plan = row as Record<string,unknown>;
    return plan.gss_code === code && plan.active === false && plan.adapter_type === 'playwright' &&
      plan.scrape_status === 'planned' && plan.last_success === null &&
      plan.last_scraped === '2026-05-24T19:39:31.674+00:00' &&
      plan.notes === 'Custom GIS mapping platform — Playwright likely needed';
  }
  return row === null && independent.has(code);
}

// Coalesce concurrent callers on one warm instance. Evict failures immediately.
function memo<T>(ttl: number, keep:(rows:T[])=>boolean = rows=>!!rows.length) {
  const cache = new Map<string, {created:number, until:number, result:Promise<T[]>}>();
  return async (key:string, read:()=>Promise<T[]>) => {
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return {rows:await hit.result, created:hit.created, until:hit.until};
    cache.delete(key);
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    // The picker may drop expired options and the schedule may discard past
    // visits at London midnight. During the last hour, cap both at that boundary.
    const created=Date.now();
    const now=new Date(created);
    const remaining=(1440-londonMinutesOfDay(now))*60000-now.getUTCSeconds()*1000-now.getUTCMilliseconds();
    const until=created+Math.min(ttl,remaining);
    const result = read();
    cache.set(key, {created,until,result});
    let rows:T[] = [];
    try {
      rows = await result;
      return {rows,created,until};
    } finally {
      if (!keep(rows) && cache.get(key)?.result === result) cache.delete(key);
    }
  };
}

const addresses = memo<BinAddress>(3600000);
const selections = memo<{address:string,collections:BinCollection[],collectionWindows?:CollectionWindow[]}>(3600000,rows=>!!rows[0]?.collections.length);
const dates = memo<BinCollection>(3600000);
export async function jointAddresses(adapter:BinAdapter, code:string, postcode:string) {
  return (await addresses(code+'/'+postcode,()=>adapter.lookupAddresses(postcode))).rows;
}

export async function jointSchedule(adapter:BinAdapter, code:string, postcode:string, uprn:string) {
  const lookup = adapter.lookupSelection;
  if (lookup) {
    const {rows,created,until}=await selections(code+'/'+postcode+'/'+uprn,async()=>{
      const result=await lookup(postcode,uprn);
      return result ? [result] : [];
    });
    if (!rows.length) return null;
    return {...rows[0],cached_at:new Date(created).toISOString(),expires_at:new Date(until).toISOString()};
  }
  const options = await jointAddresses(adapter,code,postcode);
  const selected = options.find(a=>a.uprn===uprn && a.postcode===postcode);
  if (!selected) return null;
  const {rows:collections,created,until} = await dates(code+'/'+postcode+'/'+uprn,()=>adapter.getCollections(selected));
  return {address:selected.display,collections,cached_at:new Date(created).toISOString(),
    expires_at:new Date(until).toISOString()};
}
