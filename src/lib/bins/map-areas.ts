export const mapAreas=['W06000023','E08000023','E06000025','E06000024','E06000010'] as const;
export type MapArea=typeof mapAreas[number];
export function isMapArea(code:string):code is MapArea {
  return mapAreas.some(area=>area===code);
}

export function allowsMap(code:string,row:unknown):row is Record<string,unknown>{
  if(!isMapArea(code)||!row||typeof row!=='object')return false;
  const plan=row as Record<string,unknown>;
  if(plan.gss_code!==code)return false;
  if(plan.active===true)return true;
  // Only replace the retired, empty North Somerset MVC address picker.
  return code==='E06000024' && plan.active===false && plan.adapter_type==='custom' &&
    plan.scrape_status==='error' && plan.last_success==='2026-12-17T03:32:19.488+00:00' &&
    plan.notes==='ASP.NET MVC form at forms.n-somerset.gov.uk | 18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading "No addresses found".';
}
