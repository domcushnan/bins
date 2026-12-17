/**
 * Adapter health tracking — fail-tolerant status updates + failure capture.
 *
 * Before this module, a single transient adapter failure flipped the
 * council's scrape_status to 'error' until the next successful scrape.
 * Now we count consecutive failures and only flip after a threshold (3 by
 * default), and we record every failure to bin_adapter_failures so we can
 * see drift in upstream response bodies.
 *
 * Tables required:
 *   - bin_councils.consecutive_failures (int, default 0)
 *   - bin_councils.last_failure_at (timestamptz, nullable)
 *   - bin_adapter_failures (see supabase/migrations/20260101000000_bins_schema.sql)
 */

import { binsDb } from './db';
import { createHash } from 'node:crypto';

const ERROR_THRESHOLD = 3;

export type AdapterFailureKind = 'lookup' | 'collections' | 'health' | 'schedule';

export interface AdapterFailureInfo {
  kind: AdapterFailureKind;
  error: string;
  upstreamStatus?: number;
  upstreamBody?: string;
  context?: Record<string, unknown>;
}

/** Hash the upstream body so we can spot when a council site structure changes. */
function bodyHash(body: string | undefined): string | null {
  if (!body) return null;
  return createHash('sha256').update(body).digest('hex').slice(0, 16);
}

/** First 500 chars — enough for diff inspection without bloating the table. */
function bodySnippet(body: string | undefined): string | null {
  return body ? body.slice(0, 500) : null;
}

/**
 * Record a failure. Increments consecutive_failures and flips scrape_status
 * to 'error' only after ERROR_THRESHOLD consecutive failures.
 */
export async function recordAdapterFailure(
  gssCode: string,
  info: AdapterFailureInfo,
): Promise<void> {
  const now = new Date().toISOString();

  // 1. Insert into failures table (best-effort).
  try {
    await binsDb.from('bin_adapter_failures').insert({
      gss_code: gssCode,
      occurred_at: now,
      kind: info.kind,
      error: info.error.slice(0, 1000),
      upstream_status: info.upstreamStatus ?? null,
      upstream_body_hash: bodyHash(info.upstreamBody),
      upstream_body_snippet: bodySnippet(info.upstreamBody),
      context: info.context ?? null,
    });
  } catch (err) {
    console.warn(`[adapter-health] failed to insert failure row for ${gssCode}:`, String(err));
  }

  // 2. Increment consecutive_failures, conditionally flip status.
  try {
    const { data } = await binsDb
      .from('bin_councils')
      .select('consecutive_failures, scrape_status')
      .eq('gss_code', gssCode)
      .maybeSingle();

    const current = (data as { consecutive_failures?: number; scrape_status?: string } | null) ?? {};
    const next = (current.consecutive_failures ?? 0) + 1;

    const update: Record<string, unknown> = {
      consecutive_failures: next,
      last_failure_at: now,
      last_scraped: now,
    };

    if (next >= ERROR_THRESHOLD && current.scrape_status !== 'error') {
      update.scrape_status = 'error';
    }

    await binsDb.from('bin_councils').update(update).eq('gss_code', gssCode);
  } catch (err) {
    console.warn(`[adapter-health] failed to update council status for ${gssCode}:`, String(err));
  }
}

/**
 * Record a success. Resets consecutive_failures and clears 'error' status.
 */
export async function recordAdapterSuccess(gssCode: string): Promise<void> {
  const now = new Date().toISOString();
  try {
    await binsDb
      .from('bin_councils')
      .update({
        scrape_status: 'live',
        last_scraped: now,
        last_success: now,
        consecutive_failures: 0,
      })
      .eq('gss_code', gssCode);
  } catch (err) {
    console.warn(`[adapter-health] failed to update success for ${gssCode}:`, String(err));
  }
}
