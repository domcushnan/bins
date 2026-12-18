import { storedOnly } from './stored-only';
// Nightly bin-cache refresh, owned by the bins product.
//
// Each dispatch picks up to MAX_PER_RUN cached addresses that expire within a
// day (oldest expiry first) and re-fetches them through the council adapter.
// It runs as three stages (fetch, parse, upsert) composed by runBinsRefresh(),
// which the `/api/cron/bins-refresh` cron calls nightly.
//
// Rules shared with the visitor-facing schedule route:
//   - a fresh schedule is cached for `cacheTtlMs` (short in December or when a
//     collection is imminent), never a flat seven days;
//   - an empty schedule never overwrites a cached one;
//   - council health goes through adapter-health, so one bad address does not
//     flip a whole council to `error`.
// A failed, empty or skipped address gets a short retry back-off on
// `expires_at` only. `cached_at` is untouched, so the read path still treats
// the row as expired and may only serve it as a marked stale fallback.

import { binsDb } from './db';
import { getAdapter as getCouncilAdapter } from './registry';
import { recordAdapterFailure, recordAdapterSuccess } from './adapter-health';
import { cacheTtlMs } from './collection-time';
import type { BinCacheRow, BinCollection, BinCouncil } from './types';
import {
  ok,
  err,
  errorFromUnknown,
  type Result,
  type RunContext,
  type FetchPayload,
  type ParsePayload,
  type UpsertPayload,
} from './run';

export const BINS_REFRESH_SLUG = 'cron-bins-refresh';
export const MAX_PER_RUN = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Retry a failed or empty address tomorrow rather than at the front of every run. */
export const FAILURE_RETRY_MS = DAY_MS;
/** Addresses whose council is inactive or has no adapter are looked at weekly. */
export const SKIPPED_RETRY_MS = 7 * DAY_MS;
const STALE_PROMOTE_MS = 2 * DAY_MS;

export type RefreshOutcome = 'refreshed' | 'empty' | 'error' | 'skipped';

export interface RefreshResult {
  gss_code: string;
  uprn: string;
  postcode: string;
  address: string;
  collections: BinCollection[] | null;
  outcome: RefreshOutcome;
  error?: string;
}

function result(row: BinCacheRow, outcome: RefreshOutcome, extra: Partial<RefreshResult> = {}): RefreshResult {
  return {
    gss_code: row.gss_code,
    uprn: row.uprn,
    postcode: row.postcode,
    address: row.address ?? '',
    collections: null,
    outcome,
    ...extra,
  };
}

export const binsRefreshAdapter = {
  slug: BINS_REFRESH_SLUG,

  async fetch(ctx: RunContext): Promise<Result<FetchPayload<BinCacheRow>>> {
    const cutoff = new Date(ctx.now.getTime() + DAY_MS).toISOString();
    const { data, error } = await binsDb
      .from('bin_cache')
      .select('*')
      .lt('expires_at', cutoff)
      .order('expires_at', { ascending: true })
      .limit(MAX_PER_RUN);
    if (error) {
      return err({ kind: 'internal', message: `bin_cache: ${error.message}`, retryable: true });
    }
    const rows = (data ?? []) as BinCacheRow[];
    ctx.logger.info('bins-refresh: expiring rows', { count: rows.length });
    return ok({ raw: rows });
  },

  async parse(raw: BinCacheRow[], ctx: RunContext): Promise<Result<ParsePayload<RefreshResult>>> {
    if (raw.length === 0) return ok({ rows: [] });

    const gssCodes = Array.from(new Set(raw.map((r) => r.gss_code)));
    const { data: councilRows, error: councilError } = await binsDb
      .from('bin_councils')
      .select('gss_code, active')
      .in('gss_code', gssCodes);
    if (councilError) {
      // Without council rows every address would look "skipped"; fail honestly.
      return err({ kind: 'internal', message: `bin_councils: ${councilError.message}`, retryable: true });
    }
    const councils = new Map<string, Pick<BinCouncil, 'gss_code' | 'active'>>();
    for (const c of (councilRows ?? []) as Pick<BinCouncil, 'gss_code' | 'active'>[]) {
      councils.set(c.gss_code, c);
    }

    const results: RefreshResult[] = [];
    for (const row of raw) {
      if (ctx.signal.aborted) {
        ctx.logger.warn('bins-refresh: deadline hit mid-scrape', { done: results.length, total: raw.length });
        break;
      }
      const council = councils.get(row.gss_code);
      const councilAdapter = getCouncilAdapter(row.gss_code);
      if (storedOnly(row.gss_code,row.postcode) || !council || !council.active || !councilAdapter) {
        results.push(result(row, 'skipped'));
        continue;
      }
      try {
        const collections = await councilAdapter.getCollections({
          uprn: row.uprn,
          display: row.address ?? '',
          postcode: row.postcode,
        });
        results.push(
          collections.length > 0
            ? result(row, 'refreshed', { collections })
            : result(row, 'empty'),
        );
      } catch (caught) {
        results.push(result(row, 'error', {
          error: caught instanceof Error ? caught.message.slice(0, 200) : 'unknown',
        }));
      }
    }
    // Rows not reached before the deadline stay expiring and are picked up next run.
    return ok({ rows: results, rowsDeferred: raw.length - results.length });
  },

  async upsert(rows: RefreshResult[], ctx: RunContext): Promise<Result<UpsertPayload>> {
    const counts = { refreshed: 0, empty: 0, errors: 0, skipped: 0, writeErrors: 0 };
    for (const r of rows) {
      if (r.outcome === 'refreshed') counts.refreshed++;
      else if (r.outcome === 'empty') counts.empty++;
      else if (r.outcome === 'error') counts.errors++;
      else counts.skipped++;
    }
    if (rows.length === 0) return ok({ rowsSeen: 0, rowsInserted: 0, rowsUpdated: 0, rowsFailed: 0 });
    if (ctx.dryRun) {
      return ok({
        rowsSeen: rows.length,
        rowsInserted: 0,
        rowsUpdated: 0,
        rowsFailed: counts.errors + counts.empty,
        evidence: { dryRun: true, ...counts },
      });
    }

    const now = ctx.now;
    const nowIso = now.toISOString();
    let written = 0;

    try {
      for (const r of rows) {
        if (r.outcome === 'refreshed' && r.collections) {
          const { error } = await binsDb.from('bin_cache').upsert(
            {
              gss_code: r.gss_code,
              uprn: r.uprn,
              postcode: r.postcode,
              address: r.address,
              schedule: r.collections,
              cached_at: nowIso,
              expires_at: new Date(now.getTime() + cacheTtlMs(r.collections, now)).toISOString(),
            },
            { onConflict: 'gss_code,uprn' },
          );
          if (error) {
            counts.writeErrors++;
            ctx.logger.warn('bins-refresh: cache write failed', { gss_code: r.gss_code, error: error.message });
            continue;
          }
          written++;
          await recordAdapterSuccess(r.gss_code);
          continue;
        }

        if (r.outcome === 'error' || r.outcome === 'empty') {
          await recordAdapterFailure(r.gss_code, {
            kind: 'collections',
            error: r.outcome === 'empty' ? 'refresh returned no collections' : r.error ?? 'unknown',
            context: { source: BINS_REFRESH_SLUG },
          });
        }
        const backoff = r.outcome === 'skipped' ? SKIPPED_RETRY_MS : FAILURE_RETRY_MS;
        const { error } = await binsDb
          .from('bin_cache')
          .update({ expires_at: new Date(now.getTime() + backoff).toISOString() })
          .eq('gss_code', r.gss_code)
          .eq('uprn', r.uprn);
        if (error) {
          counts.writeErrors++;
          ctx.logger.warn('bins-refresh: back-off write failed', { gss_code: r.gss_code, error: error.message });
        }
      }

      // Councils stuck in 'stale' for over two days become 'error' (legacy maintenance step).
      const staleCutoff = new Date(now.getTime() - STALE_PROMOTE_MS).toISOString();
      const { error: promoteError } = await binsDb
        .from('bin_councils')
        .update({ scrape_status: 'error' })
        .eq('scrape_status', 'stale')
        .lt('last_success', staleCutoff);
      if (promoteError) {
        counts.writeErrors++;
        ctx.logger.warn('bins-refresh: stale promotion failed', { error: promoteError.message });
      }
    } catch (caught) {
      return err(errorFromUnknown(caught));
    }

    return ok({
      rowsSeen: rows.length,
      rowsInserted: 0,
      rowsUpdated: written,
      rowsFailed: counts.errors + counts.empty + counts.writeErrors,
      evidence: { ...counts, written },
    });
  },
};

export interface BinsRefreshSummary {
  ok: boolean;
  stage?: 'fetch' | 'parse' | 'upsert';
  error?: string;
  rowsSeen: number;
  rowsUpdated: number;
  rowsFailed: number;
  rowsDeferred: number;
  evidence?: Record<string, unknown>;
}

/** Run one refresh pass: fetch expiring rows, re-scrape them, write results. */
export async function runBinsRefresh(ctx: RunContext): Promise<BinsRefreshSummary> {
  const empty = { rowsSeen: 0, rowsUpdated: 0, rowsFailed: 0, rowsDeferred: 0 };
  const fetched = await binsRefreshAdapter.fetch(ctx);
  if (!fetched.ok) return { ok: false, stage: 'fetch', error: fetched.error.message, ...empty };
  const parsed = await binsRefreshAdapter.parse(fetched.value.raw, ctx);
  if (!parsed.ok) return { ok: false, stage: 'parse', error: parsed.error.message, ...empty };
  const written = await binsRefreshAdapter.upsert(parsed.value.rows, ctx);
  const rowsDeferred = parsed.value.rowsDeferred ?? 0;
  if (!written.ok) {
    return { ok: false, stage: 'upsert', error: written.error.message, ...empty, rowsSeen: parsed.value.rows.length, rowsDeferred };
  }
  return {
    ok: true,
    rowsSeen: written.value.rowsSeen,
    rowsUpdated: written.value.rowsUpdated,
    rowsFailed: written.value.rowsFailed,
    rowsDeferred,
    evidence: written.value.evidence,
  };
}
