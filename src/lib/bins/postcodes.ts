// postcodes.io lookup — maps a UK postcode to its council GSS code

interface PostcodesIoResult {
  latitude?: number
  longitude?: number
  postcode: string
  admin_district: string
  codes: {
    admin_district: string
  }
}

interface PostcodesIoResponse {
  status: number
  result: PostcodesIoResult
}

export interface PostcodeMatch {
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

  const gss_code = body.result.codes?.admin_district;
  const council_name = body.result.admin_district;

  // A real postcode without a district (e.g. some Crown dependency or
  // non-geographic codes) cannot be matched to a council.
  if (!gss_code || !council_name) return { status: 'not_found' };

  return {
    status: 'found',
    match: { gss_code, council_name, postcode: body.result.postcode,
      ...(['S12000021','S12000048'].includes(gss_code)?{latitude:body.result.latitude,longitude:body.result.longitude}:{}) },
  };
}
