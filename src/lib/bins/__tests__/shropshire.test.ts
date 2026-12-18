// Synthetic tests for the Shropshire adapter. fetch is faked; nothing leaves
// the process. Postcodes, UPRNs and addresses are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shropshireAdapter, shropshireServicesToCollections } from '../adapters/shropshire';


const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}


// ── Shropshire ───────────────────────────────────────────────────────────────

const SH_SERVICES = [
  {
    serviceName: 'General Waste Collection',
    scheduleDescription: 'Every Monday fortnightly',
    serviceSchedules: [
      { currentScheduledDate: '2026-12-07T07:00:00+00:00' },
      { originalScheduledDate: '2026-12-21T00:00:00+00:00', currentScheduledDate: '2026-12-19T07:00:00+00:00' },
    ],
  },
  {
    serviceName: 'Recycling Collection',
    scheduleDescription: 'Every Monday fortnightly',
    serviceSchedules: [{ currentScheduledDate: '2026-12-28T00:00:00+00:00' }],
  },
  {
    serviceName: 'Garden Waste Collection',
    scheduleDescription: 'Every Monday fortnightly',
    serviceSchedules: [{ currentScheduledDate: '2027-06-06T23:00:00+00:00' }],
  },
];

describe('Shropshire', () => {
  it('uses the current scheduled date, as a London day', () => {
    const out = shropshireServicesToCollections(SH_SERVICES, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-19', 'general', 'grey', 'fortnightly'],
      ['2026-12-28', 'recycling', 'purple', 'fortnightly'],
      ['2027-06-07', 'garden', 'green', 'fortnightly'],
    ]);
  });

  it('posts the platform calls with the site headers', async () => {
    const seen: Array<{ path: string; body: unknown; headers: Record<string, string> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      seen.push({ path, body: JSON.parse(String(init?.body)), headers: init?.headers as Record<string, string> });
      if (path === '/api/getConfigurations') return json({ councilId: '99' });
      if (path === '/api/getPropertySearch') {
        return json({ data: [{ id: '7000001', uprn: '900000001', name: '1 Example Road, Testtown', postcode: PC }] });
      }
      if (path === '/api/getCollectionDays') return json({ activeServices: SH_SERVICES });
      return new Response('nope', { status: 404 });
    }));
    const addresses = await shropshireAdapter.lookupAddresses(PC);
    expect(addresses).toEqual([{ uprn: '7000001', display: '1 Example Road, Testtown', postcode: PC }]);
    const out = await shropshireAdapter.getCollections(addresses[0]);
    expect(out).toHaveLength(3);
    const search = seen.find(s => s.path === '/api/getPropertySearch');
    expect(search?.body).toEqual({ councilId: '99', searchQuery: PC });
    expect(search?.headers['x-recaptcha-token']).toBe('BYPASS');
    const days = seen.find(s => s.path === '/api/getCollectionDays');
    expect(days?.body).toEqual({ councilId: '99', pointId: '7000001', pointType: 'PointAddress' });
  });

  it('throws on a rejected request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ message: 'Invalid request body' }, 400)));
    await expect(shropshireAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 400/);
  });
});

