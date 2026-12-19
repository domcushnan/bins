import {isMapArea} from './map-areas';
import {londonDateKey} from './collection-time';
import {surreyStart} from './surrey';

// postcodes.io lookup — maps a UK postcode to its council GSS code

// NI 2011 Super Output Areas nest within the former districts.
// https://www.nisra.gov.uk/publications/2011-census-relationship-between-statistical-and-administrative-geographic-units-and
// https://build.nisra.gov.uk/en/metadata/variable?d=HOUSEHOLD&v=LGD93
// This identifies a postcode's statistical area, never a household route.
const causewayDistricts={ '95JJ':'Coleraine','95EE':'Ballymoney','95RR':'Limavady','95UU':'Moyle' } as const;
function formerDistrict(soa:unknown){
  if(typeof soa!=='string' || !/^95[A-Z]{2}\d{2}[WSC]\d$/.test(soa))return;
  const key=soa.slice(0,4);
  return Object.hasOwn(causewayDistricts,key)?causewayDistricts[key as keyof typeof causewayDistricts]:undefined;
}

interface PostcodesIoResult {
  quality?:number
  latitude?: number
  longitude?: number
  postcode: string
  admin_district: string
  codes: {
    lsoa11?: string
    parish?: string
    admin_district: string
  }
}

interface PostcodesIoResponse {
  status: number
  result: PostcodesIoResult
}

export interface PostcodeMatch {
  causewayDistrict?:typeof causewayDistricts[keyof typeof causewayDistricts]
  parishCode?: string
  gss_code: string
  council_name: string
  latitude?: number
  longitude?: number
  postcode: string // normalised
}

/**
 * `not_found` means postcodes.io answered and does not know the postcode.
 * `unavailable` means we could not get a usable answer (network error,
 * timeout, 5xx, malformed body) and must not tell the person their postcode
 * is wrong.
 */
export type PostcodeLookup =
  | { status: 'found'; match: PostcodeMatch }
  | { status: 'not_found' }
  | { status: 'unavailable' }

export async function lookupPostcode(
  postcode: string,
  fetchImpl: typeof fetch = fetch,
  now = new Date(),
): Promise<PostcodeLookup> {
  const encoded = encodeURIComponent(postcode.trim());
  let res: Response;
  // 5 s timeout so a slow postcodes.io doesn't burn the whole route budget
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5_000);
  try {
    res = await fetchImpl(`https://api.postcodes.io/postcodes/${encoded}`, {
      next: { revalidate: 86400 }, // cache for 24 h on Vercel
      signal: ctrl.signal,
    } as RequestInit);
  } catch {
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 404) return { status: 'not_found' };
  if (!res.ok) return { status: 'unavailable' };

  let body: PostcodesIoResponse;
  try {
    body = (await res.json()) as PostcodesIoResponse;
  } catch {
    return { status: 'unavailable' };
  }

  if (body.status === 404) return { status: 'not_found' };
  if (body.status !== 200 || !body.result) return { status: 'unavailable' };

  let gss_code = body.result.codes?.admin_district;
  const council_name = body.result.admin_district;

  // A real postcode without a district (e.g. some Crown dependency or
  // non-geographic codes) cannot be matched to a council.
  if (!gss_code || !council_name) return { status: 'not_found' };

  // Preserve provider and cache keys even if postcodes.io adopts the two
  // new authorities before the district collection systems are replaced.
  if (/^E06\d{6}$/.test(gss_code) && /^(East|West) Surrey( Council)?$/i.test(council_name)) {
    const today=londonDateKey(now);
    if(today>=surreyStart && typeof body.result.postcode==='string'){
      const {legacySurreyArea}=await import('./surrey-routing');
      gss_code=legacySurreyArea(body.result.postcode,council_name,today)??gss_code;
    }
  }

  const district=gss_code==='N09000004' && body.result.quality===1 &&
    typeof body.result.postcode==='string' &&
    body.result.postcode.replace(/\s/g,'')===postcode.toUpperCase().replace(/\s/g,'')
    ? formerDistrict(body.result.codes.lsoa11) : undefined;
  return {
    status: 'found',
    match: { gss_code, council_name, postcode: body.result.postcode,
      ...(district?{causewayDistrict:district}:{}),
      ...(gss_code==='E07000181' && typeof body.result.codes.parish==='string'?{parishCode:body.result.codes.parish}:{}),
      ...(isMapArea(gss_code)||['S12000021','S12000048','E07000090'].includes(gss_code)?{latitude:body.result.latitude,longitude:body.result.longitude}:{}) },
  };
}
