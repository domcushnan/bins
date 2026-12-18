/**
 * Small read-only client for AchieveForms (Granicus/Firmstep) portals whose
 * bin forms are driven by apibroker lookups. Used by Gravesham.
 *
 *   1. GET  {portal}/authapi/isauthenticated?uri=…  → { "auth-session": sid } + cookies
 *   2. POST {portal}/apibroker/runLookup?id={lookupId}&sid={sid}
 *        { formValues: { "<section>": { field: { value } } } }
 *        → { integration: { transformed: { rows_data, error } } }
 *
 * Only lookups are run; no form is ever saved or submitted. Every response
 * goes through assertNotBlocked, and HTTP failures or malformed bodies throw.
 */

import { BROWSER_UA, assertNotBlocked } from '../parsing';
import { firmstepLookupUrl, type FirmstepSession } from './_firmstep';

const TIMEOUT_MS = 20_000;

export type AchieveRow = Record<string, unknown>;

export interface AchieveLookupResponse {
  integration?: {
    transformed?: {
      rows_data?: Record<string, AchieveRow> | AchieveRow[];
      error?: string;
    };
  };
}

export function achieveRows(body: AchieveLookupResponse): AchieveRow[] {
  const rows = body.integration?.transformed?.rows_data;
  if (!rows) return [];
  return Array.isArray(rows) ? rows : Object.values(rows);
}

export function achieveStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
}

/** Start an apibroker session (sid plus its cookies). */
export async function openAchieveSession(portal: string, tag: string): Promise<FirmstepSession> {
  const params = new URLSearchParams({
    uri: `${portal}/en`,
    hostname: new URL(portal).hostname,
    withCredentials: 'true',
  });
  let res: Response | null = null;
  try {
    res = await fetch(`${portal}/authapi/isauthenticated?${params}`, {
      headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA, 'X-Requested-With': 'XMLHttpRequest' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    res = null;
  }
  const text = res ? await res.text() : null;
  assertNotBlocked(res, text, tag);
  if (!res!.ok) throw new Error(`${tag}: session HTTP ${res!.status}`);
  let sid: string | undefined;
  try {
    sid = (JSON.parse(text ?? '') as { 'auth-session'?: string })['auth-session'];
  } catch {
    sid = undefined;
  }
  if (!sid) throw new Error(`${tag}: no auth-session`);
  const list = typeof res!.headers.getSetCookie === 'function' ? res!.headers.getSetCookie() : [];
  const cookies = list.map(c => c.split(';')[0].trim()).filter(c => c.includes('=')).join('; ');
  return { sid, cookies: cookies || undefined };
}

/** Run one apibroker lookup and return its body. Integration errors throw. */
export async function runAchieveLookup(
  portal: string,
  tag: string,
  session: FirmstepSession,
  lookupId: string,
  section: string,
  fields: Record<string, string>,
): Promise<AchieveLookupResponse> {
  const formValues = {
    [section]: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { value: v }])),
  };
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/javascript, */*; q=0.01',
    Origin: portal,
    Referer: `${portal}/fillform/?iframe_id=fillform-frame-1&db_id=`,
    'X-Requested-With': 'XMLHttpRequest',
    'User-Agent': BROWSER_UA,
  };
  if (session.cookies) headers.Cookie = session.cookies;
  let res: Response | null = null;
  try {
    res = await fetch(firmstepLookupUrl(portal, lookupId, session), {
      method: 'POST',
      headers,
      body: JSON.stringify({ formValues }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    res = null;
  }
  const text = res ? await res.text() : null;
  assertNotBlocked(res, text, tag);
  if (!res!.ok) throw new Error(`${tag}: runLookup ${lookupId} HTTP ${res!.status}`);
  let body: AchieveLookupResponse | null = null;
  try {
    body = JSON.parse(text ?? '') as AchieveLookupResponse;
  } catch {
    body = null;
  }
  const transformed = body && typeof body === 'object' ? body.integration?.transformed : undefined;
  if (!transformed) throw new Error(`${tag}: unexpected runLookup ${lookupId} response`);
  if (typeof transformed.error === 'string' && transformed.error.trim()) {
    throw new Error(`${tag}: runLookup ${lookupId} reported an integration error`);
  }
  return body!;
}
