import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunContext } from '../run';

// ── Mocked bins database ───────────────────────────────────────────────────
type Call = { table: string; op: string; args: unknown[]; filters: unknown[][] };
const calls: Call[] = [];
const responses: Record<string, { data?: unknown; error: { message: string } | null }> = {};

function chain(table: string) {
  const call: Call = { table, op: 'select', args: [], filters: [] };
  const c: Record<string, unknown> = {};
  const record = (op: string) => (...args: unknown[]) => {
    if (['select', 'upsert', 'update'].includes(op) && call.op === 'select' && call.args.length === 0) {
      call.op = op;
      call.args = args;
      calls.push(call);
    } else {
      call.filters.push([op, ...args]);
    }
    return c;
  };
  for (const op of ['select', 'upsert', 'update', 'lt', 'eq', 'in', 'order', 'limit']) c[op] = record(op);
  c.then = (resolve: (v: unknown) => void) =>
    resolve(responses[`${table}.${call.op}`] ?? { data: null, error: null });
  return c;
}

vi.mock('../db', () => ({ binsDb: { from: (t: string) => chain(t) } }));

const getCollections = vi.fn();
vi.mock('../registry', () => ({
  getAdapter: (gss: string) => (gss === 'X00000099' ? null : { getCollections }),
}));

const recordAdapterFailure = vi.fn();
const recordAdapterSuccess = vi.fn();
vi.mock('../adapter-health', () => ({
  recordAdapterFailure: (...a: unknown[]) => recordAdapterFailure(...a),
  recordAdapterSuccess: (...a: unknown[]) => recordAdapterSuccess(...a),
}));

import { binsRefreshAdapter, FAILURE_RETRY_MS, SKIPPED_RETRY_MS } from '../refresh';

// Synthetic data only.
const NOW = new Date('2026-03-10T03:00:00Z');
const row = (gss: string, uprn: string) => ({
  gss_code: gss, uprn, postcode: 'ZZ1 1ZZ', address: '1 Test Street',
  schedule: [], cached_at: '2026-03-01T00:00:00Z', expires_at: '2026-03-08T00:00:00Z',
});

function ctx(overrides: Partial<RunContext> = {}): RunContext {
  const log = () => undefined;
  return {
    now: NOW, signal: new AbortController().signal,
    logger: { info: log, warn: log, error: log }, dryRun: false, ...overrides,
  };
}

beforeEach(() => {
  calls.length = 0;
  for (const k of Object.keys(responses)) delete responses[k];
  getCollections.mockReset();
  recordAdapterFailure.mockReset();
  recordAdapterSuccess.mockReset();
});

describe('bins refresh', () => {
  it('keeps the cron slug', () => {
    expect(binsRefreshAdapter.slug).toBe('cron-bins-refresh');
  });

  it('fetches the soonest-expiring rows first', async () => {
    responses['bin_cache.select'] = { data: [row('X00000001', 'U1')], error: null };
    const res = await binsRefreshAdapter.fetch(ctx());
    expect(res.ok).toBe(true);
    expect(calls[0].filters).toContainEqual(['order', 'expires_at', { ascending: true }]);
  });

  it('fails the run when the council lookup errors, instead of skipping everything', async () => {
    responses['bin_councils.select'] = { data: null, error: { message: 'down' } };
    const res = await binsRefreshAdapter.parse([row('X00000001', 'U1')], ctx());
    expect(res.ok).toBe(false);
  });

  it('classifies refreshed, empty, error and skipped rows', async () => {
    responses['bin_councils.select'] = {
      data: [
        { gss_code: 'X00000001', active: true },
        { gss_code: 'X00000002', active: false },
        { gss_code: 'X00000099', active: true },
      ],
      error: null,
    };
    getCollections
      .mockResolvedValueOnce([{ type: 'general', date: '2026-03-20', frequency: 'weekly' }])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('council site down'));
    const res = await binsRefreshAdapter.parse(
      [row('X00000001', 'U1'), row('X00000001', 'U2'), row('X00000001', 'U3'), row('X00000002', 'U4'), row('X00000099', 'U5')],
      ctx(),
    );
    if (!res.ok) throw new Error('expected ok');
    expect(res.value.rows.map((r) => r.outcome)).toEqual(['refreshed', 'empty', 'error', 'skipped', 'skipped']);
    expect(res.value.rowsDeferred).toBe(0);
  });

  it('reports unreached rows as deferred when the deadline hits', async () => {
    responses['bin_councils.select'] = { data: [{ gss_code: 'X00000001', active: true }], error: null };
    const ac = new AbortController();
    ac.abort();
    const res = await binsRefreshAdapter.parse([row('X00000001', 'U1'), row('X00000001', 'U2')], ctx({ signal: ac.signal }));
    if (!res.ok) throw new Error('expected ok');
    expect(res.value.rows).toHaveLength(0);
    expect(res.value.rowsDeferred).toBe(2);
  });

  it('caches a fresh schedule with the shared TTL policy and records success', async () => {
    const collections = [{ type: 'general', date: '2026-03-20', frequency: 'weekly' }];
    const res = await binsRefreshAdapter.upsert(
      [{ gss_code: 'X00000001', uprn: 'U1', postcode: 'ZZ1 1ZZ', address: '1 Test Street', collections, outcome: 'refreshed' }] as never,
      ctx(),
    );
    if (!res.ok) throw new Error('expected ok');
    const upsert = calls.find((c) => c.table === 'bin_cache' && c.op === 'upsert');
    const payload = upsert?.args[0] as { expires_at: string; schedule: unknown };
    // Next collection 10 days away in March: standard seven days.
    expect(payload.expires_at).toBe(new Date(NOW.getTime() + 7 * 86_400_000).toISOString());
    expect(payload.schedule).toEqual(collections);
    expect(recordAdapterSuccess).toHaveBeenCalledWith('X00000001');
    expect(res.value).toMatchObject({ rowsUpdated: 1, rowsFailed: 0 });
  });

  it('uses the short TTL when the next collection is imminent', async () => {
    const collections = [{ type: 'general', date: '2026-03-11', frequency: 'weekly' }];
    await binsRefreshAdapter.upsert(
      [{ gss_code: 'X00000001', uprn: 'U1', postcode: 'ZZ1 1ZZ', address: '', collections, outcome: 'refreshed' }] as never,
      ctx(),
    );
    const upsert = calls.find((c) => c.op === 'upsert');
    expect((upsert?.args[0] as { expires_at: string }).expires_at).toBe(new Date(NOW.getTime() + 86_400_000).toISOString());
  });

  it('never overwrites the cache on an empty or failed refresh; backs off and records the failure', async () => {
    const res = await binsRefreshAdapter.upsert(
      [
        { gss_code: 'X00000001', uprn: 'U2', postcode: 'ZZ1 1ZZ', address: '', collections: null, outcome: 'empty' },
        { gss_code: 'X00000001', uprn: 'U3', postcode: 'ZZ1 1ZZ', address: '', collections: null, outcome: 'error', error: 'boom' },
        { gss_code: 'X00000002', uprn: 'U4', postcode: 'ZZ1 1ZZ', address: '', collections: null, outcome: 'skipped' },
      ] as never,
      ctx(),
    );
    if (!res.ok) throw new Error('expected ok');
    expect(calls.some((c) => c.op === 'upsert')).toBe(false);
    // No direct council status flip: health goes through the 3-strike tracker.
    expect(calls.some((c) => c.table === 'bin_councils' && c.op === 'update' && c.filters.some((f) => f[0] === 'eq' && f[1] === 'gss_code'))).toBe(false);
    expect(recordAdapterFailure).toHaveBeenCalledTimes(2);
    const backoffs = calls.filter((c) => c.table === 'bin_cache' && c.op === 'update');
    expect(backoffs.map((c) => (c.args[0] as { expires_at: string }).expires_at)).toEqual([
      new Date(NOW.getTime() + FAILURE_RETRY_MS).toISOString(),
      new Date(NOW.getTime() + FAILURE_RETRY_MS).toISOString(),
      new Date(NOW.getTime() + SKIPPED_RETRY_MS).toISOString(),
    ]);
    // Back-off touches expires_at only, never cached_at or the schedule.
    for (const c of backoffs) expect(Object.keys(c.args[0] as object)).toEqual(['expires_at']);
    expect(res.value.rowsFailed).toBe(2);
  });

  it('counts a failed cache write instead of reporting it as refreshed', async () => {
    responses['bin_cache.upsert'] = { error: { message: 'write failed' } };
    const res = await binsRefreshAdapter.upsert(
      [{ gss_code: 'X00000001', uprn: 'U1', postcode: 'ZZ1 1ZZ', address: '', collections: [{ type: 'general', date: '2026-03-20', frequency: 'weekly' }], outcome: 'refreshed' }] as never,
      ctx(),
    );
    if (!res.ok) throw new Error('expected ok');
    expect(res.value).toMatchObject({ rowsUpdated: 0, rowsFailed: 1 });
    expect(recordAdapterSuccess).not.toHaveBeenCalled();
  });

  it('writes nothing in a dry run', async () => {
    const res = await binsRefreshAdapter.upsert(
      [{ gss_code: 'X00000001', uprn: 'U1', postcode: 'ZZ1 1ZZ', address: '', collections: null, outcome: 'error' }] as never,
      ctx({ dryRun: true }),
    );
    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(0);
  });
});
