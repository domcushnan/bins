import { NextRequest, NextResponse } from 'next/server';
import { accountsEnabled } from '@/lib/bins/accounts/config';
import { userFromRequest } from '@/lib/bins/accounts/request';
import { getSavedAddress } from '@/lib/bins/accounts/store';

export const dynamic = 'force-dynamic';

// GET /api/account/me — what the lookup page needs to know about the visitor.
export async function GET(req: NextRequest) {
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!accountsEnabled()) return NextResponse.json({ enabled: false, signedIn: false }, { headers });
  try {
    const user = await userFromRequest(req);
    if (!user) return NextResponse.json({ enabled: true, signedIn: false }, { headers });
    const address = await getSavedAddress(user.id);
    return NextResponse.json({ enabled: true, signedIn: true, email: user.email, address }, { headers });
  } catch (err) {
    console.error('[bins/account/me]', err);
    return NextResponse.json({ enabled: true, signedIn: false }, { headers });
  }
}
