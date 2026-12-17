import { NextResponse } from 'next/server';
import { hasDebugToken } from '@/lib/bins/debug-token';

export const maxDuration = 60;

/**
 * Diagnostic endpoint: test adapters directly from the Vercel runtime.
 * Requires `x-bins-debug-token` header matching BINS_DEBUG_TOKEN env var.
 * Supports ?adapter=pembrokeshire|powys (default: powys)
 * For Pembrokeshire: ?adapter=pembrokeshire&postcode=<postcode>
 * For raw fetch test: ?adapter=pembro-raw&postcode=<postcode>
 * postcode is required; uprn and address are needed for the Powys collection test.
 */
export async function GET(req: Request) {
  if (!hasDebugToken(req.headers)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const { searchParams } = new URL(req.url);
  const adapter  = searchParams.get('adapter') ?? 'powys';
  const postcode = searchParams.get('postcode') ?? '';
  const uprn     = searchParams.get('uprn')     ?? '';
  const address  = searchParams.get('address')  ?? '';
  if (!postcode) {
    return NextResponse.json({ error: 'postcode query parameter is required' }, { status: 400 });
  }

  if (adapter === 'pembro-raw') {
    // Raw fetch test for Pembrokeshire — returns status, headers, and body snippet
    const BASE = 'https://nearest.pembrokeshire.gov.uk';
    const HEADERS = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Accept-Language': 'en-GB,en;q=0.9',
      'Referer': 'https://nearest.pembrokeshire.gov.uk/',
      'X-Requested-With': 'XMLHttpRequest',
    };
    const url = `${BASE}/searchaddresses?query=${encodeURIComponent(postcode.trim().toUpperCase())}`;

    // Step 1: get homepage cookie
    let cookie = '';
    try {
      const homeRes = await fetch(`${BASE}/`, {
        headers: { ...HEADERS, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
      });
      const setCookieHeader = homeRes.headers.get('set-cookie') ?? '';
      cookie = setCookieHeader.split(';').find(p => p.includes('PCCDMZ='))?.trim() ?? '';
    } catch (e) {
      cookie = `ERROR: ${String(e)}`;
    }

    // Step 2: fetch addresses
    let status = 0;
    let body = '';
    let fetchError = '';
    try {
      const res = await fetch(url, {
        headers: {
          ...HEADERS,
          ...(cookie && !cookie.startsWith('ERROR') ? { Cookie: cookie } : {}),
        },
      });
      status = res.status;
      body = await res.text();
    } catch (e) {
      fetchError = String(e);
    }

    return NextResponse.json({
      url,
      cookie: cookie || '(none)',
      status,
      body: body.slice(0, 500),
      fetchError: fetchError || null,
    });
  }

  if (adapter === 'pembrokeshire') {
    try {
      const { pembrokeshireAdapter } = await import('@/lib/bins/adapters/pembrokeshire');
      const addresses = await pembrokeshireAdapter.lookupAddresses(postcode);
      if (addresses.length === 0) {
        return NextResponse.json({ postcode, count: 0, addresses });
      }
      const targetUprn = searchParams.get('uprn') ?? addresses[0].uprn;
      const targetAddr = addresses.find(a => a.uprn === targetUprn) ?? addresses[0];
      const collections = await pembrokeshireAdapter.getCollections(targetAddr);
      return NextResponse.json({ postcode, addresses, uprn: targetAddr.uprn, count: collections.length, collections });
    } catch (err) {
      return NextResponse.json({ error: String(err) }, { status: 500 });
    }
  }

  // Default: Powys
  try {
    const { powysAdapter } = await import('@/lib/bins/adapters/powys');
    const collections = await powysAdapter.getCollections({ uprn, display: address, postcode });
    return NextResponse.json({ postcode, uprn, address, count: collections.length, collections });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
