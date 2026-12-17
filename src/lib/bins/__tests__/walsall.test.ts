// Synthetic tests for the Walsall adapter. fetch is faked; nothing leaves the
// process. UPRN, round names and dates are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { walsallAdapter } from '../adapters/walsall';

const ADDRESS = { uprn: '100000001', display: '1 Example Road', postcode: 'ZZ1 1ZZ' };

const GET_BINS =
  '<a href="/BinCollections/Details?roundname=ROUND1&amp;bintype=Grey%20bin%20general">Grey</a>' +
  '<a href="/BinCollections/Details?roundname=ROUND2&amp;bintype=Green%20bin%20recycling">Green</a>';

const details = (dates: string[]) =>
  `<script>var modelData = ${JSON.stringify(dates.map(d => ({ firstdate: d })))};</script>`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('walsallAdapter.getCollections', () => {
  it('sends the standard User-Agent on the details request and drops past dates', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-17T09:00:00Z'));

    const detailsHeaders: Array<Record<string, string>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/GetBins')) return new Response(GET_BINS, { status: 200 });
        if (url.includes('/Details')) {
          const headers = init?.headers as Record<string, string>;
          detailsHeaders.push(headers);
          // The council's firewall rejects requests without a User-Agent.
          if (!headers?.['User-Agent']) return new Response('blocked', { status: 403 });
          return url.includes('ROUND1')
            ? new Response(details(['10/12/2026', '24/12/2026', '07/01/2027']), { status: 200 })
            : new Response(details(['31/12/2026']), { status: 200 });
        }
        return new Response('not found', { status: 404 });
      }),
    );

    const out = await walsallAdapter.getCollections(ADDRESS);
    expect(detailsHeaders).toHaveLength(2);
    expect(detailsHeaders.every(h => typeof h['User-Agent'] === 'string' && h['User-Agent'].length > 0)).toBe(true);
    expect(out.map(c => [c.date, c.bin_type]).sort()).toEqual([
      ['2026-12-24', 'general'],
      ['2026-12-31', 'recycling'],
      ['2027-01-07', 'general'],
    ]);
  });
});
