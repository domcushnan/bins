import { NextRequest, NextResponse } from 'next/server';
import { binsDb } from '@/lib/bins/db';
import { jsonError, sameOrigin, userFromRequest } from '@/lib/bins/accounts/request';
import { removeAddress, saveAddress } from '@/lib/bins/accounts/store';

const GSS_CODE_RE = /^[A-Z]\d{8}$/;

// POST /api/account/address  { gss_code, uprn, postcode, address }
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError('Forbidden', 403);
  const user = await userFromRequest(req).catch(() => null);
  if (!user) return jsonError('Sign in first', 401);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const str = (k: string) => (typeof body?.[k] === 'string' ? (body[k] as string).trim() : '');
  const address = { gss_code: str('gss_code'), uprn: str('uprn'), postcode: str('postcode'), address: str('address') };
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
