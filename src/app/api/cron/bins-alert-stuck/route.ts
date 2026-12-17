/**
 * Daily alert for bin-council adapters that are stuck.
 *
 * Reads `bin_councils` (written by the bins-health-probe cron at 03:30 UTC)
 * and reports every council where:
 *   - scrape_status = 'error', AND
 *   - consecutive_failures >= 3, AND
 *   - last_success IS NULL OR last_success < now() - 7 days.
 *
 * Three strikes plus seven days stale filters out flaps, so the digest only
 * contains adapters that need a human. If BINS_ALERT_WEBHOOK_URL is set, the
 * digest is POSTed there as JSON `{ "text": "...", "councils": [...] }` (the
 * `text` field works with Slack- and Discord-style incoming webhooks; the
 * `councils` list lets Seldex's Mr Bin file one task per stuck council). If
 * BINS_ALERT_WEBHOOK_SECRET is set it is sent as `Authorization: Bearer ...`.
 * A database error is reported too, with no `councils` list. With zero stuck
 * councils it still posts an "all clear" line, so a missing daily message is
 * itself a signal. Without the webhook the route just returns the JSON.
 *
 * Schedule: 0 8 * * * (08:00 UTC daily).
 * Required env: CRON_SECRET. Optional: BINS_ALERT_WEBHOOK_URL, BINS_ALERT_WEBHOOK_SECRET.
 */

import { NextRequest, NextResponse } from 'next/server';
import { binsDb } from '@/lib/bins/db';
import { isAuthorizedCronRequest, withCronTracking } from '@/lib/bins/cron';

export const maxDuration = 60;

const CONSECUTIVE_FAILURE_THRESHOLD = 3;
const STALE_AFTER_DAYS = 7;

interface StuckCouncil {
  gss_code: string;
  name: string | null;
  consecutive_failures: number | null;
  last_success: string | null;
  last_failure_at: string | null;
}

interface AlertResult {
  ok: boolean;
  stuck_count: number;
  alert_sent: boolean;
  alert_error?: string;
  councils: StuckCouncil[];
}

function isCronAuthorised(req: NextRequest): boolean {
  return isAuthorizedCronRequest(req);
}

async function sendAlert(
  text: string,
  councils: StuckCouncil[] | null,
): Promise<{ sent: boolean; error?: string }> {
  const url = process.env.BINS_ALERT_WEBHOOK_URL;
  if (!url) return { sent: false };
  const secret = process.env.BINS_ALERT_WEBHOOK_SECRET;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (secret) headers.Authorization = `Bearer ${secret}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(councils ? { text, councils } : { text }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? { sent: true } : { sent: false, error: `webhook HTTP ${res.status}` };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function daysSince(iso: string | null): string {
  if (!iso) return 'never';
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return 'never';
  const days = Math.floor(ms / 86_400_000);
  if (days === 0) return '<1d';
  if (days === 1) return '1d';
  return `${days}d`;
}

function formatMessage(councils: StuckCouncil[]): string {
  if (councils.length === 0) {
    return `🟢 Bins probe alert\n\nAll live adapters healthy — no councils stuck (>=${CONSECUTIVE_FAILURE_THRESHOLD} consecutive failures, >${STALE_AFTER_DAYS}d since last success).`;
  }
  const header = `🗑 Bins probe alert: ${councils.length} council${councils.length === 1 ? '' : 's'} stuck\n` +
    `(>=${CONSECUTIVE_FAILURE_THRESHOLD} consecutive failures, >${STALE_AFTER_DAYS}d since last success)`;

  const lines = councils.map((c) => {
    const name = c.name ?? '(unnamed)';
    const fails = c.consecutive_failures ?? 0;
    const stale = daysSince(c.last_success);
    return `• ${c.gss_code} ${name} — ${fails} fails, last ok ${stale}`;
  });

  // Keep the message short enough for chat webhooks (Slack/Discord limits).
  const body = lines.join('\n');
  const MAX_BODY = 3500;
  if (body.length > MAX_BODY) {
    const truncated = lines.slice(0, 40).join('\n');
    return `${header}\n\n${truncated}\n\n…and ${councils.length - 40} more (truncated)`;
  }
  return `${header}\n\n${body}`;
}

async function runBinsAlertStuck(): Promise<AlertResult> {
  const cutoffIso = new Date(Date.now() - STALE_AFTER_DAYS * 86_400_000).toISOString();

  // Pull error-status councils with enough failures, then filter the
  // "last_success IS NULL OR last_success < cutoff" predicate in JS — the
  // supabase-js .or() shorthand for NULL-or-lt is fiddly and gets it wrong
  // more often than it gets it right.
  const { data, error } = await binsDb
    .from('bin_councils')
    .select('gss_code, name, consecutive_failures, last_success, last_failure_at')
    .eq('scrape_status', 'error')
    .gte('consecutive_failures', CONSECUTIVE_FAILURE_THRESHOLD)
    .order('consecutive_failures', { ascending: false })
    .order('name', { ascending: true });

  if (error) {
    console.error('[bins-alert-stuck] DB error:', error.message);
    const alert = await sendAlert(
      '🔴 Bins probe alert\n\nCould not read council health from the database, so stuck councils are unknown today.',
      null,
    );
    return {
      ok: false,
      stuck_count: 0,
      alert_sent: alert.sent,
      alert_error: alert.error ? `db: ${error.message}; ${alert.error}` : `db: ${error.message}`,
      councils: [],
    };
  }

  const all = (data ?? []) as StuckCouncil[];
  const stuck = all.filter((c) => c.last_success === null || c.last_success < cutoffIso);

  const message = formatMessage(stuck);
  const alert = await sendAlert(message, stuck);

  console.log(
    `[bins-alert-stuck] stuck=${stuck.length} alert_sent=${alert.sent}` +
    (alert.error ? ` alert_error="${alert.error}"` : ''),
  );

  return {
    ok: true,
    stuck_count: stuck.length,
    alert_sent: alert.sent,
    alert_error: alert.error,
    councils: stuck,
  };
}

async function handle(req: NextRequest): Promise<Response> {
  if (!isCronAuthorised(req)) {
    return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  }
  return withCronTracking('bins-alert-stuck', async () => {
    const result = await runBinsAlertStuck();
    return NextResponse.json(result);
  });
}

export async function GET(req: NextRequest): Promise<Response> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(req);
}
