import { beforeEach, describe, expect, it, vi } from 'vitest';

const select = vi.fn();
let result: { data: unknown; error: { message: string } | null };

vi.mock('../db', () => {
  const chain = {
    select: (cols: string) => { select(cols); return chain; },
    order: () => chain,
    then: (resolve: (v: unknown) => void) => resolve(result),
  };
  return { binsDb: { from: () => chain } };
});

import { getCouncilStatus, PUBLIC_COUNCIL_COLUMNS } from '../status';

beforeEach(() => { select.mockClear(); });

describe('getCouncilStatus', () => {
  it('selects only public columns, never scraper config', async () => {
    result = { data: [], error: null };
    await getCouncilStatus();
    expect(select).toHaveBeenCalledWith(PUBLIC_COUNCIL_COLUMNS);
    expect(PUBLIC_COUNCIL_COLUMNS).not.toMatch(/adapter_config|base_url|\*/);
  });

  it('counts statuses', async () => {
    result = {
      data: [
        { gss_code: 'X1', name: 'A', country: 'wales', adapter_type: 'custom', active: true, last_scraped: null, last_success: null, scrape_status: 'live', notes: null },
        { gss_code: 'X2', name: 'B', country: 'wales', adapter_type: 'planned', active: false, last_scraped: null, last_success: null, scrape_status: 'planned', notes: null },
      ],
      error: null,
    };
    const { stats } = await getCouncilStatus();
    expect(stats).toEqual({ total: 2, active: 1, live: 1, stale: 0, error: 0, planned: 1 });
  });

  it('throws on a database error so callers can say so instead of showing an empty table', async () => {
    result = { data: null, error: { message: 'boom' } };
    await expect(getCouncilStatus()).rejects.toThrow(/boom/);
  });
});
