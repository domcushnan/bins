import { NextResponse } from 'next/server';
import { getCouncilStatus } from '@/lib/bins/status';

export const dynamic = 'force-dynamic';

// GET /api/bins/status
// Returns all councils (public columns only) + aggregate stats. No auth required.
export async function GET() {
  try {
    return NextResponse.json(await getCouncilStatus());
  } catch (err) {
    console.error('[bins/status]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Database error', code: 'database_error' }, { status: 500 });
  }
}
