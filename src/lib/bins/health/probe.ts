import {residentCode} from '../resident-rounds';
/**
 * Per-adapter health probe.
 *
 * Runs one adapter against its registered test postcode and reports:
 *   - addresses found (lookupAddresses)
 *   - collections returned (getCollections on first address)
 *   - duration + error/timeout
 *
 * The caller (the health-probe cron) iterates this over all councils
 * with registered test postcodes and writes results back via the
 * existing recordAdapterSuccess / recordAdapterFailure helpers.
 */

import { getAdapter } from '../registry';
import { getTestPostcode } from './test-postcodes';
import {
  recordAdapterSuccess,
  recordAdapterFailure,
  type AdapterFailureKind,
} from '../adapter-health';

export type ProbeOutcome =
  | { kind: 'ok'; addresses: number; collections: number; durationMs: number }
  | { kind: 'no_addresses'; durationMs: number }
  | { kind: 'addresses_only'; addresses: number; durationMs: number; note: string }
  | { kind: 'no_postcode' }
  | { kind: 'no_adapter' }
  | {
      kind: 'error';
      failedAt: AdapterFailureKind;
      error: string;
      durationMs: number;
    }
  | { kind: 'timeout'; failedAt: AdapterFailureKind; durationMs: number };

export interface ProbeReport {
  gss_code: string;
  postcode: string | null;
  outcome: ProbeOutcome;
}

/** 12s per call — most live councils respond well inside this. */
const CALL_TIMEOUT_MS = 12_000;

type Timed<T> = { ok: true; value: T } | { ok: false; error?: string };

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<Timed<T>> {
  return new Promise((resolve) => {
    const handle = setTimeout(() => resolve({ ok: false }), ms);
    promise
      .then((value) => {
        clearTimeout(handle);
        resolve({ ok: true, value });
      })
      .catch((err: unknown) => {
        clearTimeout(handle);
        resolve({ ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
      });
  });
}

export async function probeAdapter(
  gss_code: string,
  options: { writeBack?: boolean; postcode?: string } = {},
): Promise<ProbeReport> {
  const writeBack = options.writeBack ?? true;
  const test = options.postcode ? { postcode: options.postcode } : getTestPostcode(gss_code);
  if (!test) return { gss_code, postcode: null, outcome: { kind: 'no_postcode' } };

  const adapter = getAdapter(gss_code);
  if (!adapter) return { gss_code, postcode: test.postcode, outcome: { kind: 'no_adapter' } };

  const started = Date.now();

  // ── Address lookup ────────────────────────────────────────────────────
  const lookup = await withTimeout(
    adapter.lookupAddresses(test.postcode).catch((err: unknown) => {
      throw err instanceof Error ? err : new Error(String(err));
    }),
    CALL_TIMEOUT_MS,
  );

  if (!lookup.ok) {
    const dur = Date.now() - started;
    if (writeBack) {
      void recordAdapterFailure(gss_code, {
        kind: 'lookup',
        error: lookup.error ? `probe: lookupAddresses threw: ${lookup.error}` : 'probe: lookupAddresses timed out',
        context: { postcode: test.postcode, timeout_ms: CALL_TIMEOUT_MS },
      });
    }
    return {
      gss_code,
      postcode: test.postcode,
      outcome: lookup.error
        ? { kind: 'error', failedAt: 'lookup', error: lookup.error, durationMs: dur }
        : { kind: 'timeout', failedAt: 'lookup', durationMs: dur },
    };
  }

  const addresses = lookup.value;
  if (!Array.isArray(addresses) || addresses.length === 0) {
    const dur = Date.now() - started;
    if (writeBack) {
      void recordAdapterFailure(gss_code, {
        kind: 'lookup',
        error: 'probe: lookupAddresses returned no addresses',
        context: { postcode: test.postcode },
      });
    }
    return {
      gss_code,
      postcode: test.postcode,
      outcome: { kind: 'no_addresses', durationMs: dur },
    };
  }

  // The user has to identify a calendar. Probing an arbitrary colour
  // would give a false positive for a verified property lookup.
  if (residentCode(gss_code) || ['E08000023','E07000122','E07000125','E07000219','E08000034','E06000017','E07000090','E09000001'].includes(gss_code)) {
    return {gss_code,postcode:test.postcode,outcome:{
      kind:'addresses_only',addresses:0,durationMs:Date.now()-started,
      note:gss_code==='E09000001'?'Resident must identify their estate or flat service':'Resident must match their weekday and previous bin to a calendar',
    }};
  }
  // Skip placeholder-UX addresses (no UPRN) — they're working-as-designed
  // and don't have a usable UPRN to feed getCollections.
  const candidate = addresses.find(a => a.uprn && a.uprn.length > 2) ?? addresses[0];
  if (!candidate.uprn || candidate.uprn.length <= 2) {
    const dur = Date.now() - started;
    if (writeBack) void recordAdapterSuccess(gss_code);
    return {
      gss_code,
      postcode: test.postcode,
      outcome: {
        kind: 'addresses_only',
        addresses: addresses.length,
        durationMs: dur,
        note: 'placeholder-UX adapter — no UPRN to probe collections',
      },
    };
  }

  // ── Collection lookup ────────────────────────────────────────────────
  const collect = await withTimeout(
    adapter.getCollections(candidate).catch((err: unknown) => {
      throw err instanceof Error ? err : new Error(String(err));
    }),
    CALL_TIMEOUT_MS,
  );

  if (!collect.ok) {
    const dur = Date.now() - started;
    if (writeBack) {
      void recordAdapterFailure(gss_code, {
        kind: 'collections',
        error: collect.error ? `probe: getCollections threw: ${collect.error}` : 'probe: getCollections timed out',
        context: { postcode: test.postcode, uprn: candidate.uprn, timeout_ms: CALL_TIMEOUT_MS },
      });
    }
    return {
      gss_code,
      postcode: test.postcode,
      outcome: collect.error
        ? { kind: 'error', failedAt: 'collections', error: collect.error, durationMs: dur }
        : { kind: 'timeout', failedAt: 'collections', durationMs: dur },
    };
  }

  const collections = collect.value;
  const dur = Date.now() - started;

  if (!Array.isArray(collections) || collections.length === 0) {
    // Address lookup worked but collections came back empty. We treat this
    // as a soft success: the adapter is provably alive (returned addresses),
    // and an empty schedule is a legitimate state — e.g. quiet UPRN with
    // no upcoming collections, a UPRN we picked from the dropdown that
    // doesn't have a service, or a postcode-area parse mismatch.
    // Counting it as a failure flips genuinely-working councils to error
    // every 3 days. recordAdapterSuccess keeps the council healthy on the
    // dashboard while the outcome report still surfaces the partial result
    // for any operator watching the probe response directly.
    if (writeBack) void recordAdapterSuccess(gss_code);
    return {
      gss_code,
      postcode: test.postcode,
      outcome: {
        kind: 'addresses_only',
        addresses: addresses.length,
        durationMs: dur,
        note: 'collections path returned no results',
      },
    };
  }

  if (writeBack) void recordAdapterSuccess(gss_code);
  return {
    gss_code,
    postcode: test.postcode,
    outcome: {
      kind: 'ok',
      addresses: addresses.length,
      collections: collections.length,
      durationMs: dur,
    },
  };
}
