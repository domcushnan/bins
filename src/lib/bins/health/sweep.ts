/**
 * Background postcode sweep.
 *
 * Every run picks the councils tested least recently and, for each one,
 * tries its registered probe postcode plus a random real postcode from the
 * same outcode (via postcodes.io), so we test more than one street per
 * council over time. Results go to bin_probe_results. Runs on Vercel Cron,
 * so it does not depend on anyone's computer being on.
 */
import { binsDb } from '../db';
import { getAdapter } from '../registry';
import { lookupPostcode } from '../postcodes';
import { loadTestPostcodes } from './test-postcodes';
import { probeAdapter, type ProbeReport } from './probe';
import { sweepAllowed } from './write-on-lookup';

export interface SweepRow {
  gss_code: string;
  postcode: string;
  source: 'probe' | 'random';
  outcome: string;
  failed_at: string | null;
  error: string | null;
  addresses: number | null;
  collections: number | null;
  duration_ms: number | null;
}

export function outcodeOf(postcode: string): string | null {
  const m = postcode.trim().toUpperCase().match(/^([A-Z]{1,2}\d[A-Z\d]?)\s*\d[A-Z]{2}$/);
  return m ? m[1] : null;
}

export function reportToRow(report: ProbeReport, source: SweepRow['source']): SweepRow {
  const o = report.outcome;
  const base = {
    gss_code: report.gss_code,
    postcode: report.postcode ?? '',
    source,
    outcome: o.kind,
    failed_at: null as string | null,
    error: null as string | null,
    addresses: null as number | null,
    collections: null as number | null,
    duration_ms: 'durationMs' in o ? o.durationMs : null,
  };
  switch (o.kind) {
    case 'ok':
      return { ...base, addresses: o.addresses, collections: o.collections };
    case 'addresses_only':
      return { ...base, addresses: o.addresses, error: o.note };
    case 'no_addresses':
      return { ...base, addresses: 0 };
    case 'error':
      return { ...base, failed_at: o.failedAt, error: o.error };
    case 'timeout':
      return { ...base, failed_at: o.failedAt, error: 'timeout' };
    default:
      return base;
  }
}

/** A random real postcode in the same outcode that maps to the same council. */
export async function randomPostcodeInCouncil(
  probePostcode: string,
  gss_code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const outcode = outcodeOf(probePostcode);
  if (!outcode) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5_000);
      const res = await fetchImpl(
        `https://api.postcodes.io/random/postcodes?outcode=${encodeURIComponent(outcode)}`,
        { signal: ctrl.signal, cache: 'no-store' } as RequestInit,
      ).finally(() => clearTimeout(timer));
      if (!res.ok) return null;
      const body = (await res.json()) as { result?: { postcode?: string; codes?: { admin_district?: string } } };
      const pc = body.result?.postcode;
      if (pc && body.result?.codes?.admin_district === gss_code) return pc;
    } catch {
      return null;
    }
  }
  return null;
}

/** Councils to test this run: least recently swept first. */
export async function pickCouncils(limit: number): Promise<string[]> {
  const probes = loadTestPostcodes();
  const { data: councils, error } = await binsDb
    .from('bin_councils')
    .select('gss_code')
    .eq('active', true);
  if (error) throw new Error(`bin_councils: ${error.message}`);
  const candidates = (councils ?? [])
    .map((c: { gss_code: string }) => c.gss_code)
    .filter((g: string) => probes[g] && getAdapter(g));

  const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const { data: recent } = await binsDb
    .from('bin_probe_results')
    .select('gss_code, run_at')
    .gte('run_at', since)
    .order('run_at', { ascending: false })
    .limit(5000);
  const last = new Map<string, number>();
  for (const r of (recent ?? []) as { gss_code: string; run_at: string }[]) {
    if (!last.has(r.gss_code)) last.set(r.gss_code, new Date(r.run_at).getTime());
  }
  const now = Date.now();
  return candidates
    .filter((g: string) => sweepAllowed(g, last.get(g), now))
    .sort((a: string, b: string) => (last.get(a) ?? 0) - (last.get(b) ?? 0))
    .slice(0, limit);
}

/** Test one council: its probe postcode (with health write-back) then a random one. */
export async function sweepCouncil(gss_code: string): Promise<SweepRow[]> {
  const probe = loadTestPostcodes()[gss_code];
  if (!probe) return [];
  const rows: SweepRow[] = [reportToRow(await probeAdapter(gss_code), 'probe')];
  const random = await randomPostcodeInCouncil(probe.postcode, gss_code);
  if (random) {
    // Confirm postcodes.io agrees before blaming the adapter.
    const check = await lookupPostcode(random);
    if (check.status === 'found' && check.match.gss_code === gss_code) {
      rows.push(reportToRow(await probeAdapter(gss_code, { postcode: check.match.postcode, writeBack: false }), 'random'));
    }
  }
  return rows;
}
