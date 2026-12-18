/**
 * Chesterfield Borough Council bin day adapter.
 * GSS: E07000034
 *
 * The council's "check bin collections" page embeds a Salesforce Lightning Out
 * app served anonymously from myaccount.chesterfield.gov.uk. Its components
 * call public Apex methods through the Aura endpoint:
 *
 *   0. GET /anonymous/c/cbc_VE_CollectionDaysLO.app?aura.format=JSON&...
 *      → app bootstrap JSON; we read the framework id (fwuid) and the
 *        `loaded` map that every Aura request must echo back (cached briefly)
 *   1. POST /anonymous/aura  CBC_VE_CollectionDays.getAddressListFromPostCode
 *      → a JSON string of [{ label, value: UPRN }]
 *   2. POST /anonymous/aura  CBC_VE_CollectionDays.getServicesByUPRN
 *      → the property's services, each with its next scheduled collection
 *   3. POST /anonymous/aura  CBC_VE_CollectionDays.getFutureTasks
 *      → later collections per service task (best effort; step 2 alone still
 *        gives the next date for each bin)
 *
 * All three calls are reads made by the public page itself.
 *
 * TLS: the host sends only its leaf certificate. Browsers and curl fetch the
 * missing GlobalSign intermediate themselves, Node does not, so requests go
 * through an undici agent that adds that public intermediate to Node's root
 * store. Hostname and chain checks to a trusted root still apply.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { rootCertificates } from 'node:tls';
import { Agent, fetch as undiciFetch } from 'undici';
import {
  assertNotBlocked,
  BROWSER_UA,
  dedupeCollections,
  inferBinType,
  normalisePostcode,
} from '../parsing';

const HOST = 'https://myaccount.chesterfield.gov.uk';
const APP = 'c:cbc_VE_CollectionDaysLO';
const APP_URL =
  `${HOST}/anonymous/c/cbc_VE_CollectionDaysLO.app?aura.format=JSON&aura.formatAdapter=LIGHTNING_OUT`;
const AURA_URL = `${HOST}/anonymous/aura?r=1&aura.ApexAction.execute=1`;
const PAGE_URI = '/bins-and-recycling/bin-collections/check-bin-collections';
const CLASSNAME = 'CBC_VE_CollectionDays';
const TAG = 'Chesterfield';
const CONFIG_TTL_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 20_000;

/** GlobalSign GCC R3 EV TLS CA 2025, issued by GlobalSign Root CA - R3 (expires 2027-07-16). */
const GLOBALSIGN_GCC_R3_EV_2025 = `
-----BEGIN CERTIFICATE-----
MIIElzCCA3+gAwIBAgIRAIPahmyfUtUakxi40OfAMWkwDQYJKoZIhvcNAQELBQAw
TDEgMB4GA1UECxMXR2xvYmFsU2lnbiBSb290IENBIC0gUjMxEzARBgNVBAoTCkds
b2JhbFNpZ24xEzARBgNVBAMTCkdsb2JhbFNpZ24wHhcNMjUwNzE2MDMwNTQ2WhcN
MjcwNzE2MDAwMDAwWjBTMQswCQYDVQQGEwJCRTEZMBcGA1UEChMQR2xvYmFsU2ln
biBudi1zYTEpMCcGA1UEAxMgR2xvYmFsU2lnbiBHQ0MgUjMgRVYgVExTIENBIDIw
MjUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDEG4l4CpUk556CyXIA
B3ihV2b8sWMNGwnW0wCpuaHHA5rlXpSWE1AD6r9hyGhQOrc45nPOj6Fvsqw8dFZw
FpAJzlk6FxhYP1ve8KPJvIpt6f5v28jOlzfs8c7dJ8ZmqKHB0Zj6RbAvA9vAl2A3
j0mu+ooXN3/QaFvVihDV/SRyOfFBlhPAsRk8y97tLPWx7/4YzfE6NSLKsU1yF+tf
BTttbaXTH/cWY/KQE3ZHTFRo6XouemjPBP9CDXeTR11tm37Bgn3QOj93FHdi1JJp
eNBGEOGvM8qhTV/77kDiUyOvsp4jZOhas6kIRn8nWK7fCPNdFJYi1Ctvd7gnQ1gB
lW71AgMBAAGjggFrMIIBZzAOBgNVHQ8BAf8EBAMCAYYwHQYDVR0lBBYwFAYIKwYB
BQUHAwEGCCsGAQUFBwMCMBIGA1UdEwEB/wQIMAYBAf8CAQAwHQYDVR0OBBYEFGMQ
f+QoM5r4R2BZUn5XEMdN+BcWMB8GA1UdIwQYMBaAFI/wS3+oLkUkrk1Q+mOai97i
3Ru8MHsGCCsGAQUFBwEBBG8wbTAuBggrBgEFBQcwAYYiaHR0cDovL29jc3AyLmds
b2JhbHNpZ24uY29tL3Jvb3RyMzA7BggrBgEFBQcwAoYvaHR0cDovL3NlY3VyZS5n
bG9iYWxzaWduLmNvbS9jYWNlcnQvcm9vdC1yMy5jcnQwNgYDVR0fBC8wLTAroCmg
J4YlaHR0cDovL2NybC5nbG9iYWxzaWduLmNvbS9yb290LXIzLmNybDAtBgNVHSAE
JjAkMAcGBWeBDAEBMAwGCisGAQQBoDIKAQEwCwYJKwYBBAGgMgEBMA0GCSqGSIb3
DQEBCwUAA4IBAQCtcTjIgw+tiW7E+sCTJ36nrC0IOxMpwE+nTaUG1xQJb+QE18vF
cPvEiqv8OonEBkQJFQ1N5YdDu9kydDYXBmIheYD9Z//TlUBnLL7HBje1ugplB0xE
jpU52q0XLxe6nHfeEKnslZ/Q/eDEsjZKxwF51SlGO6ap+09hfdbfMXDkTsfa+yXg
dIxZRCud0QEBTZAow0iCs3rf5wVALhhh2ePEwqxEm1LkUhvkJMLSCobYcJ+vXprK
JijbpPM602H1kqxNcD/nE7aCNm7g5GTaT04SCGYiQJ32r9mhx34peuYz05pY+AA3
aVB22PDvfoNyGZyClRtNt4KKg8dGJlYEhc3D
-----END CERTIFICATE-----
`;

let agent: Agent | null = null;

/**
 * fetch() with the missing intermediate trusted, a timeout and the standard
 * user agent. Returns null when the request gets no answer.
 */
async function chesterfieldFetch(url: string, init: RequestInit = {}): Promise<Response | null> {
  agent ??= new Agent({ connect: { ca: [...rootCertificates, GLOBALSIGN_GCC_R3_EV_2025.trim()] } });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await undiciFetch(url, {
      ...(init as Parameters<typeof undiciFetch>[1]),
      headers: { 'User-Agent': BROWSER_UA, ...(init.headers as Record<string, string> | undefined) },
      signal: ctrl.signal,
      dispatcher: agent,
    });
    return res as unknown as Response;
  } catch (err) {
    console.error('[chesterfield] fetch error:', String(err));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface AuraConfig {
  fwuid: string;
  loaded: Record<string, string>;
  fetchedAt: number;
}

let cachedConfig: AuraConfig | null = null;

export function resetChesterfieldConfigCache(): void {
  cachedConfig = null;
}

/** Read the framework id and loaded-app map from the app bootstrap JSON. */
export function parseChesterfieldAppConfig(text: string): Omit<AuraConfig, 'fetchedAt'> {
  let data: { auraConfig?: { context?: { fwuid?: string; loaded?: Record<string, string> } } };
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${TAG}: app bootstrap was not JSON`);
  }
  const ctx = data?.auraConfig?.context;
  if (!ctx?.fwuid) throw new Error(`${TAG}: app bootstrap had no framework id`);
  return { fwuid: ctx.fwuid, loaded: ctx.loaded ?? {} };
}

async function getConfig(blockCheck: boolean): Promise<AuraConfig> {
  if (cachedConfig && Date.now() - cachedConfig.fetchedAt < CONFIG_TTL_MS) return cachedConfig;
  const res = await chesterfieldFetch(APP_URL, { headers: { Accept: 'application/json' } });
  const body = res ? await res.text() : null;
  if (blockCheck) assertNotBlocked(res, body, TAG);
  if (!res || !res.ok) throw new Error(`${TAG}: app bootstrap failed (HTTP ${res?.status ?? 'no answer'})`);
  cachedConfig = { ...parseChesterfieldAppConfig(body ?? ''), fetchedAt: Date.now() };
  return cachedConfig;
}

interface AuraAction {
  state?: string;
  returnValue?: unknown;
  error?: unknown;
}

/** Pull the Apex return value out of an Aura response body. */
export function parseAuraResponse(text: string): unknown {
  let data: { actions?: AuraAction[]; exceptionEvent?: boolean };
  try {
    data = JSON.parse(text.replace(/^\s*while\(1\);\s*/, ''));
  } catch {
    throw new Error(`${TAG}: Aura response was not JSON`);
  }
  const action = data?.actions?.[0];
  if (!action || action.state !== 'SUCCESS') {
    throw new Error(`${TAG}: Apex call failed (${action?.state ?? 'no action'})`);
  }
  // Apex results come wrapped as { returnValue, cacheable }; a method that
  // returned null leaves only { cacheable }.
  const rv = action.returnValue as { returnValue?: unknown; cacheable?: boolean } | null | undefined;
  if (rv && typeof rv === 'object' && ('returnValue' in rv || 'cacheable' in rv)) {
    return rv.returnValue ?? null;
  }
  return rv ?? null;
}

async function callApex(
  method: string,
  params: Record<string, unknown>,
  blockCheck = false,
): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const cfg = await getConfig(blockCheck);
    const message = {
      actions: [{
        id: '1;a',
        descriptor: 'aura://ApexActionController/ACTION$execute',
        callingDescriptor: 'UNKNOWN',
        params: { namespace: '', classname: CLASSNAME, method, params, cacheable: false, isContinuation: false },
      }],
    };
    const context = { mode: 'PROD', fwuid: cfg.fwuid, app: APP, loaded: cfg.loaded, dn: [], globals: {}, uad: false };
    const form = new URLSearchParams({
      message: JSON.stringify(message),
      'aura.context': JSON.stringify(context),
      'aura.pageURI': PAGE_URI,
      'aura.token': 'null',
    });
    const res = await chesterfieldFetch(AURA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', Accept: 'application/json' },
      body: form.toString(),
    });
    const body = res ? await res.text() : null;
    if (blockCheck) assertNotBlocked(res, body, TAG);
    if (!res || !res.ok) throw new Error(`${TAG}: Aura request failed (HTTP ${res?.status ?? 'no answer'})`);
    // A stale framework id comes back as a client-out-of-sync event: refresh and retry once.
    if (attempt === 0 && /clientOutOfSync|markup:\/\/aura:clientOutOfSync/.test(body ?? '')) {
      cachedConfig = null;
      continue;
    }
    return parseAuraResponse(body ?? '');
  }
  throw new Error(`${TAG}: Aura framework out of sync`);
}

/** The address list arrives as a JSON string of { label, value } picklist entries. */
export function parseChesterfieldAddresses(raw: unknown, postcode: string): BinAddress[] {
  if (raw === null || raw === undefined || raw === '') return [];
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      throw new Error(`${TAG}: address list was not JSON`);
    }
  }
  if (!Array.isArray(list)) throw new Error(`${TAG}: unexpected address list`);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const item of list as Array<{ label?: string; value?: string | number }>) {
    const uprn = String(item?.value ?? '').trim();
    const display = String(item?.label ?? '').trim();
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

interface ScheduleInstance {
  currentScheduledDate?: string;
}

export interface ChesterfieldService {
  cbcFriendlyServiceName?: string;
  firstServiceTask?: {
    id?: number | string;
    firstServiceTaskSchedule?: { nextInstance?: ScheduleInstance | null } | null;
  } | null;
}

export interface ChesterfieldFutureTask {
  serviceTaskRef?: { value?: Array<number | string> };
  instances?: ScheduleInstance[];
}

/** A UTC timestamp from the service, as a London calendar date. */
function londonDate(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

const CHESTERFIELD_TYPES: ReadonlyArray<readonly [RegExp, BinCollection['bin_type'], string]> = [
  [/food/i, 'food', 'unknown'],
  [/garden/i, 'garden', 'green'],
  [/recycl/i, 'recycling', 'blue'],
  [/general|refuse|residual/i, 'general', 'black'],
];

function classify(name: string): { bin_type: BinCollection['bin_type']; colour: string } {
  for (const [re, bin_type, colour] of CHESTERFIELD_TYPES) {
    if (re.test(name)) return { bin_type, colour };
  }
  return { bin_type: inferBinType(name), colour: 'unknown' };
}

function tidyName(name: string): string {
  return name.replace(/\s*\(household\)\s*$/i, '').trim();
}

/**
 * Combine each service's next date with any later dates from the future-task
 * call, keyed by service task id, and drop anything before today in London.
 */
export function buildChesterfieldCollections(
  services: ChesterfieldService[],
  future: ChesterfieldFutureTask[] = [],
  now: Date = new Date(),
): BinCollection[] {
  const today = londonDate(now.toISOString())!;
  const laterByTask = new Map<string, ScheduleInstance[]>();
  for (const f of future) {
    const id = f?.serviceTaskRef?.value?.[0];
    if (id !== undefined && Array.isArray(f.instances)) laterByTask.set(String(id), f.instances);
  }
  const out: BinCollection[] = [];
  for (const svc of services) {
    const name = String(svc?.cbcFriendlyServiceName ?? '').trim();
    if (!name) continue;
    const { bin_type, colour } = classify(name);
    const task = svc.firstServiceTask;
    const instances: ScheduleInstance[] = [];
    const next = task?.firstServiceTaskSchedule?.nextInstance;
    if (next) instances.push(next);
    if (task?.id !== undefined) instances.push(...(laterByTask.get(String(task.id)) ?? []));
    for (const inst of instances) {
      const date = inst?.currentScheduledDate ? londonDate(inst.currentScheduledDate) : null;
      if (!date || date < today) continue;
      out.push({ bin_type, date, colour, frequency: 'unknown', notes: tidyName(name) });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const chesterfieldAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const raw = await callApex('getAddressListFromPostCode', { postCode: pc }, true);
    return parseChesterfieldAddresses(raw, pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const main = (await callApex('getServicesByUPRN', {
      propertyUprn: address.uprn,
      executedFrom: 'Main Website',
    })) as { reducedServices?: ChesterfieldService[] } | null;
    if (main === null) return [];
    if (typeof main !== 'object') throw new Error(`${TAG}: unexpected services response`);
    const services = Array.isArray(main.reducedServices) ? main.reducedServices : [];

    const taskIds = services
      .map(s => s.firstServiceTask?.id)
      .filter((id): id is number | string => id !== undefined && id !== null);
    let future: ChesterfieldFutureTask[] = [];
    if (taskIds.length) {
      try {
        const res = (await callApex('getFutureTasks', { serviceTaskIds: taskIds, daysAhead: 90 })) as
          { serviceTaskInstances?: ChesterfieldFutureTask[] } | null;
        future = Array.isArray(res?.serviceTaskInstances) ? res!.serviceTaskInstances : [];
      } catch {
        // Later dates are a bonus; the next date per bin is already known.
        future = [];
      }
    }
    return buildChesterfieldCollections(services, future);
  },
};
