import {isMapArea} from './map-codes';
export {mapAreas,isMapArea,type MapArea} from './map-codes';

const decemberPickers:Record<string,string>={
  "S12000006": "LocalGov Drupal. 2-step form POST for collections (GET form_build_id then POST with UPRN). | 18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading \"No addresses found\".",
  "S12000010": "LocalGov Drupal waste module. 3-step fetch: GET page for CSRF, POST postcode, GET /view/{uprn}. Parses <time datetime> and waste-collection__day--type spans. | 18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading \"No addresses found\"."
};
function reviewedPicker(code:string,row:unknown){
  if(!Object.hasOwn(decemberPickers,code) || !row || typeof row!=='object') return false;
  const r=row as Record<string,unknown>;
  return r.gss_code===code && r.active===false && r.adapter_type==='custom' &&
    r.scrape_status==='error' && r.notes===decemberPickers[code] &&
    String(r.last_scraped).startsWith('2026-12-18T03:30:30.') &&
    String(r.last_success).startsWith('2026-12-17T');
}

// These legacy adapters already failed from the hosted runtime. Keep them
// disabled and offer the independent schedule only for these exact records.
const retired:Record<string,string>={
  E06000009:'the self-service host refuses connections from Vercel',
  E07000134:'the council site starts returning 403 to Vercel after a few requests',
  E07000040:'the council site returns 403 to Vercel',
  E07000041:'the address finder returns 403 to Vercel',
  E07000065:'the council site returns 403 to Vercel',
  E06000059:'the council site returns 403 to Vercel',
};
export function allowsMap(code:string,row:unknown):boolean{
  if((code==='E07000221'||code==='E07000134'||code==='E07000040'||code==='E07000064'||code==='E07000047') && row===null)return true;
  if(!isMapArea(code)||!row||typeof row!=='object')return false;
  const plan=row as Record<string,unknown>;
  if(plan.gss_code!==code)return false;
  if(code==='E07000221')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && plan.notes==="Address API returns 401 to plain requests; no workaround.";
  if(code==='E06000037')return plan.active===false && plan.adapter_type==='playwright' &&
    plan.scrape_status==='error' && plan.notes==="Custom form (.rubbish_collection_difs_*) — requires browser automation (Playwright). | 18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading \"No addresses found\".";
  if(code==='E07000193')return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.notes==="Works from a home connection but the council site does not answer Vercel; inactive, no workaround.";
  if(code==='E06000004')return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.notes==="Cloudflare challenge on the council site, which hosts the lookup; AchieveService site unavailable. No workaround.";
  if(code==='W06000024')return plan.active===true && plan.adapter_type==='planned' &&
    plan.scrape_status==='live' && plan.notes===null;
  if(code==='E09000013')return plan.active===true && plan.adapter_type==='custom' && plan.scrape_status==='live';
  if(code==='E07000171')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped===null &&
    plan.base_url==='https://api.eu.recollect.net' &&
    plan.notes==='ReCollect address endpoint answers 401; adapter held back pending a decision.';
  if(code==='W06000004')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && String(plan.last_success).startsWith('2026-12-17T') &&
    String(plan.last_scraped).startsWith('2026-12-18T03:31:13.') &&
    plan.notes==='18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading "No addresses found".';
  if(code==='E06000057')return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped==='2026-05-24T19:41:07.687+00:00' &&
    plan.notes==='WAF (Barracuda/Cloudflare) blocks all server-side requests to both bincollection.northumberland.gov.uk and main portal.';
  if(code==='E07000143')return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Works from a home connection but the council site returns 403 to Vercel; inactive, no workaround.';
  if(code==='E07000135')return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Works from a home connection but the council site started returning 403 to Vercel after a few lookups; inactive, no workaround.';
  if(code==='E07000131')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Lookup host filters by user agent; no adapter.';
  if(code==='E07000088'||code==='E07000089')return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes===(code==='E07000088'
      ? 'Works from a home connection; from Vercel the council site answers 403. Inactive, no workaround.'
      : 'Works from a home connection; from Vercel the lookup gets an empty CloudFront 202 (a bot check). Inactive, no workaround.');
  if(code==='E07000136')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Whole site is behind a Cloudflare challenge; no adapter.';
  if(code==='E09000030')return plan.active===true && plan.adapter_type==='custom' && plan.scrape_status==='live';
  if(code==='E09000033')return plan.active===true && plan.adapter_type==='custom' &&
    plan.scrape_status==='live' && typeof plan.notes==='string' && plan.notes.includes('USRN-based');
  if(code==='S12000008')return plan.active===true && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.notes==='Uses Recollect widget (JSONP-only). Server-side fetch not possible. Stub adapter — no live data.';
  if(code==='S12000030')return plan.active===true && plan.adapter_type==='playwright' &&
    plan.scrape_status==='error' && plan.notes==='Salesforce Experience Cloud, route-number based — no public API';
  if(code==='E07000069')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Lookup is by street name only (no postcode or property search); would need the street-search flow. No adapter.';
  if(code==='E08000037')return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.last_success===null &&
    plan.last_scraped==='2026-12-18T03:33:30.524+00:00' &&
    typeof plan.notes==='string' && plan.notes.startsWith('Blocked (Dec 2026): the bin collection checker returns a Cloudflare bot challenge');
  // Offer the independent numbered picker only while the existing
  // Caerphilly record reports an error. Leave healthy lookups alone.
  if(code==='W06000018')return plan.active===true && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.notes===null;
  if(code==='E07000107')return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Works from a home connection but the council site does not answer Vercel; inactive, no workaround.';
  if(code==='E07000113')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Bin lookup serves a Cloudflare challenge to plain requests; no workaround.';
  if(code==='E08000024')return plan.active===false && plan.adapter_type==='custom' &&
    // The healthy standalone dashboard changes the health fields nightly.
    // Keep the exact retired website record guard, not its probe timestamps.
    (plan.scrape_status==='error' || plan.scrape_status==='live') &&
    plan.notes==='Blocked (Dec 2026): the bin-day lookup moved to www.sunderland.gov.uk/bindays, which sits behind a Cloudflare bot challenge for automated clients. Not bypassed by design. Previous: ASP.NET WebForms scrape with ViewState. | 18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading "No addresses found".';
  if(code==='E07000106')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Collection dates come only from an API that returns 403 to non-browser requests; no workaround.';
  if(code==='E07000115')return plan.active===true && plan.adapter_type==='custom' &&
    plan.scrape_status==='live' && plan.last_success===null && plan.last_scraped===null && plan.notes===null;
  if(code==='E08000010')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && plan.last_success==='2026-12-17T03:32:11.116+00:00' &&
    plan.last_scraped==='2026-12-18T03:32:47.821+00:00' &&
    plan.notes==='18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading "No addresses found".';
  if(code==='E07000033')return plan.active===false && plan.adapter_type==='planned' && plan.scrape_status==='planned' &&
    plan.notes==='Lookup gives a round code and week pattern, not dates; bank holiday weeks differ. No adapter.';
  if(code==='E07000122')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='planned' && plan.notes==='Map gives weekday and frequency pattern only, not published dates.';
  if(code==='E07000125')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='planned' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Directory search links to zone PDF calendars only.';
  if(code==='E07000214')return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Works from a home connection; from Vercel the collections API answers 403. Inactive, no workaround.';
  if(code==='E07000216'||code==='E07000217')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Only a Whitespace portal, which refuses Vercel; no adapter.';
  if(code==='E07000121'||code==='E07000228')return plan.active===false && plan.adapter_type==='whitespace' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Works from a home connection but the Whitespace portal returns 403 to Vercel; inactive, no workaround.';
  if(Object.hasOwn(retired,code))return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Works from a home connection but '+retired[code]+'; inactive, no workaround.';
  if(code==='E08000034')return plan.active===true && plan.adapter_type==='custom';
  if(code==='S12000028')return plan.active===false && plan.adapter_type==='playwright' &&
    plan.scrape_status==='error' && plan.last_success===null &&
    plan.last_scraped==='2026-12-18T03:30:42.614+00:00' &&
    plan.notes==='GIS-backed custom form — Playwright likely needed | 18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading "No addresses found".';
  if(code==='E07000140')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Address lookup is behind a Cloudflare challenge; no adapter.';
  if(code==='W06000013')return plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped==='2026-12-18T03:31:25.801+00:00' &&
    plan.notes==="Blocked (Dec 2026): the council's bin portal (bridgendportal.azurewebsites.net) rejects automated clients, including headless browsers, with a firewall 404. Not bypassed by design. | 18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading \"No addresses found\".";
  if(code==='S12000047')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped==='2026-05-24T20:04:30.084+00:00' &&
    plan.notes==="Verint Cloud Services eForms. Unlike GM Verint councils, Fife enforces citizen auth at API gateway. Form name is bin_calendar. Needs browser-based auth flow.";
  if(code==='E08000028')return plan.active===true && plan.adapter_type==='custom' && plan.scrape_status==='planned';
  if(plan.active===true)return true;
  if (code === 'E06000007' && row && typeof row === 'object') {
    const plan = row as Record<string,unknown>;
    return plan.gss_code === code && plan.active === false && plan.adapter_type === 'planned' &&
      plan.scrape_status === 'error' && plan.last_success === null && plan.last_scraped === null &&
      plan.base_url === 'https://www.warrington.gov.uk' &&
      plan.notes === 'Bin lookup page serves a Cloudflare challenge to cloud requests; no workaround.';
  }
  if(code==='E07000139')return plan.active===false && plan.adapter_type==='planned' &&
    plan.scrape_status==='error' && plan.last_success===null && plan.last_scraped===null &&
    plan.notes==='Full schedule page is behind a Cloudflare challenge; no adapter.';
  if(reviewedPicker(code,row))return true;
  // Only replace the retired, empty North Somerset MVC address picker.
  return code==='E06000024' && plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.last_success==='2026-12-17T03:32:19.488+00:00' &&
    plan.notes==='ASP.NET MVC form at forms.n-somerset.gov.uk | 18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading "No addresses found".';
}
