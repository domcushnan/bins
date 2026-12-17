/**
 * Probe postcodes for the daily health probe.
 *
 * Each entry maps a council's GSS code to a known-valid residential postcode
 * in that area. The probe runs lookupAddresses(postcode) and, if any address
 * is returned, getCollections(address[0]).
 *
 * Real postcodes are deployment configuration, not source code, so they are
 * not committed. They are loaded, in order of preference, from:
 *   1. BINS_PROBE_POSTCODES  env var holding the JSON document, or
 *   2. ./probe-postcodes.json (gitignored) in the working directory.
 * See probe-postcodes.example.json for the format and the list of councils
 * that have a working adapter worth probing.
 *
 * Adding a new entry:
 *   - Confirm via postcodes.io: GET /postcodes/{code} should return
 *     admin_district matching the council name.
 *   - Pick a residential postcode (not commercial-only).
 *   - Don't add plannedAdapter councils: they return [] and only add noise.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface TestPostcode {
  postcode: string;
  /** Optional note about quirks (e.g. "placeholder-UX"). */
  note?: string;
}

interface ProbeFileEntry {
  gss_code?: unknown;
  postcode?: unknown;
  note?: unknown;
}

const GSS_RE = /^[ENSW]\d{8}$/;

/** Parse the probe-postcodes JSON document. Exported for tests. */
export function parseProbePostcodes(raw: string): Record<string, TestPostcode> {
  const doc = JSON.parse(raw) as { postcodes?: ProbeFileEntry[] } | ProbeFileEntry[];
  const list = Array.isArray(doc) ? doc : (doc.postcodes ?? []);
  const out: Record<string, TestPostcode> = {};
  for (const entry of list) {
    const gss = typeof entry.gss_code === 'string' ? entry.gss_code.trim() : '';
    const postcode = typeof entry.postcode === 'string' ? entry.postcode.trim() : '';
    if (!GSS_RE.test(gss) || !postcode) continue;
    out[gss] = typeof entry.note === 'string' ? { postcode, note: entry.note } : { postcode };
  }
  return out;
}

let cache: Record<string, TestPostcode> | null = null;

/** All configured probe postcodes, keyed by GSS code. Empty when unconfigured. */
export function loadTestPostcodes(): Record<string, TestPostcode> {
  if (cache) return cache;
  try {
    const fromEnv = process.env.BINS_PROBE_POSTCODES;
    if (fromEnv) {
      cache = parseProbePostcodes(fromEnv);
    } else {
      const file = join(process.cwd(), 'probe-postcodes.json');
      cache = existsSync(file) ? parseProbePostcodes(readFileSync(file, 'utf8')) : {};
    }
  } catch (err) {
    console.error('[bins/probe] Could not read probe postcodes:', String(err));
    cache = {};
  }
  return cache;
}

/** Look up the test postcode for a GSS code (null if not registered). */
export function getTestPostcode(gss_code: string): TestPostcode | null {
  return loadTestPostcodes()[gss_code] ?? null;
}

/** Total councils with test postcodes (for dashboard reporting). */
export function probeCoverage(): number {
  return Object.keys(loadTestPostcodes()).length;
}
