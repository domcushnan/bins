export const mapAreas=['W06000023','E08000023','E06000025','E06000024','E06000010','S12000006','S12000010','E06000007','E07000139','E07000064','E06000009','E07000041','E07000065','E06000059','E08000034','E07000047','E07000140','S12000028','S12000011','E08000025','W06000013','S12000047','E07000040','E07000134','E08000028'] as const;
export type MapArea=typeof mapAreas[number];
export function isMapArea(code:string):code is MapArea {
  return mapAreas.some(area=>area===code);
}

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
  if((code==='E07000134'||code==='E07000040'||code==='E07000064'||code==='E07000047') && row===null)return true;
  if(!isMapArea(code)||!row||typeof row!=='object')return false;
  const plan=row as Record<string,unknown>;
  if(plan.gss_code!==code)return false;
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
