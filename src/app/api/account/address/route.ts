import { NextRequest, NextResponse } from 'next/server';
import { binsDb } from '@/lib/bins/db';
import { jsonError, sameOrigin, userFromRequest } from '@/lib/bins/accounts/request';
import { removeAddress, saveAddress, type SavedAddress } from '@/lib/bins/accounts/store';

const GSS_CODE_RE = /^[A-Z]\d{8}$/;
// Loose UK postcode shape: outward code, optional space, inward code.
const POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}$/i;

function tidyPostcode(raw: string): string {
  const compact = raw.replace(/\s+/g, '').toUpperCase();
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}

// POST /api/account/address
//   picked from the council's list: { gss_code, uprn, postcode, address }
//   typed by the person:            { source: 'typed', postcode, address }
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError('Forbidden', 403);
  const user = await userFromRequest(req).catch(() => null);
  if (!user) return jsonError('Sign in first', 401);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const str = (k: string) => (typeof body?.[k] === 'string' ? (body[k] as string).trim() : '');
  let address: SavedAddress;
  if (body?.source === 'typed') {
    const postcode = str('postcode');
    const line = str('address').replace(/\s+/g, ' ');
    if (!POSTCODE_RE.test(postcode)) return jsonError('Enter a full UK postcode', 400);
    if (line.length < 3 || line.length > 300) return jsonError('Enter your address', 400);
    address = { source: 'typed', gss_code: null, uprn: null, postcode: tidyPostcode(postcode), address: line };
  } else {
    address = { source: 'council', gss_code: str('gss_code'), uprn: str('uprn'), postcode: str('postcode'), address: str('address') };
    if (
      !GSS_CODE_RE.test(address.gss_code) ||
      !address.uprn || address.uprn.length > 100 ||
      !address.postcode || address.postcode.length > 10 ||
      !address.address || address.address.length > 300
    ) {
      return jsonError('That address isn’t valid', 400);
    }
    const { data: council } = await binsDb.from('bin_councils').select('active').eq('gss_code', address.gss_code).maybeSingle();
    if (!(council as { active?: boolean } | null)?.active) return jsonError('That council isn’t supported', 400);
  }

  try {
    await saveAddress(user.id, address);
  } catch (err) {
    console.error('[bins/account/address]', err);
    return jsonError('Couldn’t save just now. Please try again.', 500);
  }
  return NextResponse.json({ ok: true, address });
}

// DELETE /api/account/address
export async function DELETE(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError('Forbidden', 403);
  const user = await userFromRequest(req).catch(() => null);
  if (!user) return jsonError('Sign in first', 401);
  try {
    await removeAddress(user.id);
  } catch (err) {
    console.error('[bins/account/address]', err);
    return jsonError('Couldn’t remove just now. Please try again.', 500);
  }
  return NextResponse.json({ ok: true });
}
